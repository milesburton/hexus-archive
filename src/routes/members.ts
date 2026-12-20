import { Router } from 'express';
import type { Db } from '../db.ts';
import {
  type ArchiveMember,
  claimedMemberOf,
  findArchiveMember,
  listArchiveMembers,
  listMemberPosts,
  listMemberThreads,
  memberBoards,
  openClaimOf,
  requestClaim,
} from '../members.ts';
import type { User } from '../model.ts';
import { parsePage } from '../paging.ts';
import { logAction } from '../repo.ts';
import { archiveMemberPage, archiveMembersPage, type ClaimState } from '../views/member-pages.ts';
import {
  context,
  currentUser,
  type Deps,
  field,
  parseId,
  render,
  renderError,
  requireUser,
  setFlash,
} from '../web.ts';

const claimState = (db: Db, user: User | null, member: ArchiveMember): ClaimState => {
  if (member.claimed_by !== null) {
    return { kind: 'claimed', userId: member.claimed_by, name: member.claimed_name ?? member.username };
  }
  if (!user) return { kind: 'login' };
  const linked = claimedMemberOf(db, user.id);
  if (linked) return { kind: 'has-member', memberId: linked.id, memberName: linked.username };
  const open = openClaimOf(db, user.id);
  if (open && open.member_id === member.id) return { kind: 'pending-here' };
  if (open) return { kind: 'pending-other', memberId: open.member_id, memberName: open.member_name };
  return { kind: 'can-claim' };
};

export const memberRoutes = ({ db, limits }: Deps): Router => {
  const router = Router();

  router.get('/members/archive', (req, res) => {
    const q = (typeof req.query.q === 'string' ? req.query.q : '').trim().slice(0, 50);
    render(res, archiveMembersPage(listArchiveMembers(db, parsePage(req.query.page), q), q));
  });

  router.get('/members/archive/:id', (req, res) => {
    const id = parseId(req.params.id);
    const member = id === null ? undefined : findArchiveMember(db, id);
    if (!member) return renderError(res, 404, 'There is no original member with that number.');
    render(
      res,
      archiveMemberPage(
        context(res),
        member,
        listMemberPosts(db, member, parsePage(req.query.page)),
        listMemberThreads(db, member),
        memberBoards(db, member),
        claimState(db, currentUser(res), member),
      ),
    );
  });

  router.post('/members/archive/:id/claim', requireUser, (req, res) => {
    const id = parseId(req.params.id);
    const member = id === null ? undefined : findArchiveMember(db, id);
    const user = currentUser(res);
    if (!member || !user) return renderError(res, 404, 'There is no original member with that number.');
    const evidence = field(req, 'evidence').trim();
    if (evidence.length < 20 || evidence.length > 2000) {
      return renderError(
        res,
        400,
        'Please say, in 20 to 2,000 characters, how we can tell the name was yours.',
      );
    }
    if (!limits.report(`user:${user.id}`)) {
      setFlash(req, res, 'slow-down');
      return res.redirect(303, `/members/archive/${member.id}`);
    }
    const result = requestClaim(db, member.id, user.id, evidence);
    if (result === 'requested') {
      logAction(db, { actorId: user.id, action: 'claim', targetType: 'archive_member', targetId: member.id });
    }
    setFlash(
      req,
      res,
      result === 'requested'
        ? 'claim-sent'
        : result === 'own-claim-open'
          ? 'claim-open'
          : result === 'has-member'
            ? 'claim-linked'
            : 'claim-taken',
    );
    res.redirect(303, `/members/archive/${member.id}`);
  });

  return router;
};
