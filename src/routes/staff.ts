import { type NextFunction, type Request, type Response, Router } from 'express';
import { decideClaim, listOpenClaims } from '../members.ts';
import { isRole } from '../model.ts';
import { parsePage } from '../paging.ts';
import { canBan, canChangeRole, isAdmin, isModerator } from '../permissions.ts';
import {
  createForum,
  deleteUserSessions,
  disableTwoFactor,
  findForum,
  findThread,
  findUserById,
  listForums,
  listMembers,
  listOpenReports,
  logAction,
  moveThread,
  recentModLog,
  resolveReport,
  setThreadFlag,
  setUserBan,
  setUserRole,
  softDeleteThread,
  updateForum,
} from '../repo.ts';
import { adminPage, modPage } from '../views/pages.ts';
import { context, currentUser, type Deps, field, parseId, render, renderError, setFlash } from '../web.ts';

const gate =
  (allowed: (res: Response) => boolean) =>
  (_req: Request, res: Response, next: NextFunction): void => {
    if (allowed(res)) next();
    else renderError(res, 403, 'You do not have permission to do that.');
  };

const forumInput = (req: Request) => ({
  category: field(req, 'category').trim().slice(0, 80) || 'Community',
  name: field(req, 'name').trim().slice(0, 120),
  description: field(req, 'description').trim().slice(0, 300),
  sortOrder: Number.parseInt(field(req, 'sort_order'), 10) || 0,
});

export const staffRoutes = ({ db }: Deps): Router => {
  const router = Router();
  const moderatorsOnly = gate((res) => isModerator(currentUser(res)));
  const adminsOnly = gate((res) => isAdmin(currentUser(res)));

  router.get('/mod', moderatorsOnly, (_req, res) => {
    render(res, modPage(context(res), listOpenReports(db), recentModLog(db)));
  });

  router.post('/mod/report/:id/resolve', moderatorsOnly, (req, res) => {
    const id = parseId(req.params.id);
    const user = currentUser(res);
    if (id === null || !user || !resolveReport(db, id, user.id))
      return renderError(res, 404, 'That report is not open.');
    logAction(db, { actorId: user.id, action: 'resolve', targetType: 'report', targetId: id });
    setFlash(req, res, 'saved');
    res.redirect(303, '/mod');
  });

  const threadAction = (name: string, apply: (threadId: number, req: Request) => string | null) => {
    router.post(`/thread/:id/${name}`, moderatorsOnly, (req, res) => {
      const id = parseId(req.params.id);
      const thread = id === null ? undefined : findThread(db, id);
      const user = currentUser(res);
      if (!thread || !user) return renderError(res, 404, 'That thread does not exist.');
      const problem = apply(thread.id, req);
      if (problem) return renderError(res, 400, problem);
      logAction(db, { actorId: user.id, action: name, targetType: 'thread', targetId: thread.id });
      setFlash(req, res, name === 'delete' ? 'deleted' : 'saved');
      res.redirect(303, name === 'delete' ? `/forum/${thread.forum_id}` : `/thread/${thread.id}`);
    });
  };

  const always =
    (effect: (threadId: number) => void) =>
    (threadId: number): null => {
      effect(threadId);
      return null;
    };
  threadAction(
    'lock',
    always((id) => setThreadFlag(db, id, 'is_locked', true)),
  );
  threadAction(
    'unlock',
    always((id) => setThreadFlag(db, id, 'is_locked', false)),
  );
  threadAction(
    'sticky',
    always((id) => setThreadFlag(db, id, 'is_sticky', true)),
  );
  threadAction(
    'unsticky',
    always((id) => setThreadFlag(db, id, 'is_sticky', false)),
  );
  threadAction(
    'delete',
    always((id) => softDeleteThread(db, id)),
  );
  threadAction('move', (id, req) => {
    const forumId = parseId(field(req, 'forum_id'));
    if (forumId === null || !findForum(db, forumId)) return 'Choose a board to move the thread to.';
    moveThread(db, id, forumId);
    return null;
  });

  router.get('/admin', adminsOnly, (req, res) => {
    render(
      res,
      adminPage(context(res), listMembers(db, parsePage(req.query.page)), listForums(db), listOpenClaims(db)),
    );
  });

  for (const verdict of ['approve', 'reject'] as const) {
    router.post(`/admin/claim/:id/${verdict}`, adminsOnly, (req, res) => {
      const id = parseId(req.params.id);
      const actor = currentUser(res);
      if (id === null || !actor) return renderError(res, 404, 'That claim does not exist.');
      const decision = decideClaim(db, id, actor.id, verdict === 'approve');
      if (!decision) {
        return renderError(res, 409, 'That claim is no longer open, or the member was linked meanwhile.');
      }
      logAction(db, {
        actorId: actor.id,
        action: decision.approved ? 'claim-approved' : 'claim-rejected',
        targetType: 'archive_member',
        targetId: decision.memberId,
        detail: `user ${decision.userId}`,
      });
      setFlash(req, res, 'saved');
      res.redirect(303, '/admin');
    });
  }

  router.post('/admin/user/:id/role', adminsOnly, (req, res) => {
    const id = parseId(req.params.id);
    const target = id === null ? undefined : findUserById(db, id);
    const actor = currentUser(res);
    const role = field(req, 'role');
    if (!target || !actor) return renderError(res, 404, 'That member does not exist.');
    if (!canChangeRole(actor, target)) return renderError(res, 403, 'You cannot change this member’s role.');
    if (!isRole(role)) return renderError(res, 400, 'Unknown role.');
    setUserRole(db, target.id, role);
    logAction(db, {
      actorId: actor.id,
      action: 'role',
      targetType: 'user',
      targetId: target.id,
      detail: role,
    });
    setFlash(req, res, 'saved');
    res.redirect(303, '/admin');
  });

  router.post('/admin/user/:id/reset-2fa', adminsOnly, (req, res) => {
    const id = parseId(req.params.id);
    const target = id === null ? undefined : findUserById(db, id);
    const actor = currentUser(res);
    if (!target || !actor) return renderError(res, 404, 'That member does not exist.');
    if (!canChangeRole(actor, target)) {
      return renderError(res, 403, 'You cannot reset two-factor authentication for this member.');
    }
    disableTwoFactor(db, target.id);
    deleteUserSessions(db, target.id);
    logAction(db, { actorId: actor.id, action: 'reset-2fa', targetType: 'user', targetId: target.id });
    setFlash(req, res, 'saved');
    res.redirect(303, '/admin');
  });

  const banAction = (path: 'ban' | 'unban') => {
    router.post(`/admin/user/:id/${path}`, moderatorsOnly, (req, res) => {
      const id = parseId(req.params.id);
      const target = id === null ? undefined : findUserById(db, id);
      const actor = currentUser(res);
      if (!target || !actor) return renderError(res, 404, 'That member does not exist.');
      if (!canBan(actor, target)) return renderError(res, 403, 'You cannot ban this member.');
      const reason = field(req, 'reason').trim().slice(0, 300);
      if (path === 'ban' && !reason) return renderError(res, 400, 'Please give a reason for the ban.');
      setUserBan(db, target.id, path === 'ban' ? reason : null);
      logAction(db, {
        actorId: actor.id,
        action: path,
        targetType: 'user',
        targetId: target.id,
        detail: reason,
      });
      setFlash(req, res, 'saved');
      res.redirect(303, `/member/${target.id}`);
    });
  };
  banAction('ban');
  banAction('unban');

  router.post('/admin/forum', adminsOnly, (req, res) => {
    const input = forumInput(req);
    const actor = currentUser(res);
    if (!input.name || !actor) return renderError(res, 400, 'Boards need a name.');
    const id = createForum(db, input);
    logAction(db, {
      actorId: actor.id,
      action: 'create',
      targetType: 'forum',
      targetId: id,
      detail: input.name,
    });
    setFlash(req, res, 'saved');
    res.redirect(303, '/admin');
  });

  router.post('/admin/forum/:id', adminsOnly, (req, res) => {
    const id = parseId(req.params.id);
    const actor = currentUser(res);
    const input = forumInput(req);
    if (id === null || !findForum(db, id) || !actor)
      return renderError(res, 404, 'That board does not exist.');
    if (!input.name) return renderError(res, 400, 'Boards need a name.');
    updateForum(db, id, input);
    logAction(db, {
      actorId: actor.id,
      action: 'update',
      targetType: 'forum',
      targetId: id,
      detail: input.name,
    });
    setFlash(req, res, 'saved');
    res.redirect(303, '/admin');
  });

  return router;
};
