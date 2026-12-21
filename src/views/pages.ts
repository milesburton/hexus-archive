import { type Html, html, raw } from '../html.ts';
import type { ClaimView } from '../members.ts';
import type {
  Forum,
  ForumSummary,
  ModLogEntry,
  Page,
  Post,
  PostWithAuthor,
  ReportView,
  SearchHit,
  SiteTotals,
  SubscribedThread,
  Thread,
  ThreadWithForum,
  User,
} from '../model.ts';
import { ROLES } from '../model.ts';
import { canBan, canChangeRole, canDeletePost, canEditPost, canReport, isModerator } from '../permissions.ts';
import type { OnlineMember, SearchInput } from '../repo.ts';
import { POSTS_PER_PAGE, SNIPPET_MARKS } from '../repo.ts';
import { avatarHref, uploadedAvatarHref, userAvatarHref } from './avatar.ts';
import {
  formError,
  monthYear,
  pagination,
  plural,
  postBody,
  rankBadge,
  rankFor,
  roleBadge,
  time,
} from './components.ts';
import {
  BOARD_LABELS,
  boardIcon,
  boardState,
  isUnread,
  newSince,
  THREAD_LABELS,
  threadIcon,
  threadState,
} from './icons.ts';
import { type Context, csrfField, type PageSpec } from './layout.ts';
import { claimsSection, memberTabs } from './member-pages.ts';

// Forum index

const lastPost = (f: ForumSummary): Html =>
  f.last_thread_id !== null && f.last_post_at !== null
    ? html`<a class="last-title" href="/thread/${f.last_thread_id}">${f.last_thread_title}</a>
        <div class="thread-meta">${f.last_post_author ? html`by ${f.last_post_author}, ` : ''}${time(f.last_post_at)}</div>`
    : html`<span class="thread-meta">Never</span>`;

export type Online = { readonly members: readonly OnlineMember[]; readonly guests: number };

const onlineBlock = (online: Online): Html => {
  const total = online.members.length + online.guests;
  return html`<h3 class="thead">Currently active users: ${total.toLocaleString('en-GB')}
    (${plural(online.members.length, 'member')} and ${plural(online.guests, 'guest')})</h3>
  <div class="panel">${
    online.members.length === 0
      ? html`<p>No members are active right now.</p>`
      : html`<ul class="inline-list online">${online.members.map(
          (m) =>
            html`<li><a href="/member/${m.id}"${m.role === 'member' ? '' : raw(` class="online-${m.role}"`)}>${m.username}</a></li>`,
        )}</ul>`
  }<p class="hint">Active in the last 15 minutes.</p></div>`;
};

const statsBlock = (totals: SiteTotals, ctx: Context, online: Online): Html => html`
<section class="block" aria-labelledby="whats-on">
  <h2 class="blockhead" id="whats-on">What's going on?</h2>
  ${onlineBlock(online)}
  <h3 class="thead">Statistics</h3>
  <div class="panel">
    <p>Threads: <strong>${totals.threads.toLocaleString('en-GB')}</strong> ·
      Posts: <strong>${totals.posts.toLocaleString('en-GB')}</strong> ·
      Members here: <strong>${totals.members.toLocaleString('en-GB')}</strong> ·
      <a href="/members/archive">Original members</a> recovered: <strong>${totals.original_members.toLocaleString('en-GB')}</strong></p>
    ${
      totals.newest_member_id !== null
        ? html`<p>Welcome to our newest member, <a href="/member/${totals.newest_member_id}">${totals.newest_member}</a>.</p>`
        : ''
    }
    ${ctx.user ? '' : html`<p>Were you on the old Hexus forums? <a href="/register">Register</a> and claim your old name.</p>`}
  </div>
  <h3 class="thead">Icon legend</h3>
  <ul class="legend">
    ${(['active', 'quiet', 'archive'] as const).map((s) => html`<li>${boardIcon(s)} ${BOARD_LABELS[s]}</li>`)}
  </ul>
  <p class="hint panel">${ctx.user ? 'New means posted since your last visit.' : 'New means posted in the last day. Log in to see what is new since your last visit.'}</p>
</section>`;

export const indexPage = (
  forums: readonly ForumSummary[],
  totals: SiteTotals,
  ctx: Context,
  online: Online,
  nowUnix = Math.floor(Date.now() / 1000),
): PageSpec => {
  const since = newSince(ctx.user, nowUnix);
  const categories = [...new Set(forums.map((f) => f.category))];
  const table = (category: string, i: number): Html => html`
<section class="block" aria-labelledby="cat-${i}">
  <h2 class="blockhead" id="cat-${i}">${category}</h2>
  <table class="boards">
    <thead><tr><th scope="col" class="icon-col"><span class="visually-hidden">Status</span></th><th scope="col">Forum</th><th scope="col" class="hide-narrow last-col">Last post</th><th scope="col" class="num">Threads</th><th scope="col" class="num">Posts</th></tr></thead>
    <tbody>
    ${forums
      .filter((f) => f.category === category)
      .map(
        (f, j) => html`<tr class="${j % 2 === 0 ? 'alt1' : 'alt2'}">
      <td class="icon-col">${boardIcon(boardState(f.is_archive === 1, isUnread(f.last_post_at, since)))}</td>
      <td><a class="forum-name" href="/forum/${f.id}">${f.name}</a>
        <div class="forum-desc">${f.description}</div></td>
      <td class="hide-narrow last-col">${lastPost(f)}</td>
      <td class="num">${f.thread_count.toLocaleString('en-GB')}</td>
      <td class="num">${f.post_count.toLocaleString('en-GB')}</td>
    </tr>`,
      )}
    </tbody>
  </table>
</section>`;
  return {
    title: 'Forums',
    nav: 'forums',
    body: html`<h1 class="visually-hidden">Hexus Archive forums</h1>
${categories.map(table)}
${statsBlock(totals, ctx, online)}`,
  };
};

// Thread list

const threadRow = (
  t: Thread,
  i: number,
  unread: boolean,
  board?: { readonly id: number; readonly name: string },
): Html => html`<tr class="${i % 2 === 0 ? 'alt1' : 'alt2'}">
      <td class="icon-col">${threadIcon(threadState(t, unread))}</td>
      <td>
        ${t.is_sticky ? html`<span class="badge badge-sticky">Sticky</span>` : ''}
        ${t.is_locked ? html`<span class="badge badge-archived">Locked</span>` : ''}
        <a class="thread-title${unread ? ' unread' : ''}" href="/thread/${t.id}">${t.title}</a>
        <div class="thread-meta">${t.author}, ${time(t.created_at)}${board ? html` · in <a href="/forum/${board.id}">${board.name}</a>` : ''}</div>
      </td>
      <td class="thread-meta hide-narrow last-col">${time(t.last_post_at)}</td>
      <td class="num">${t.reply_count.toLocaleString('en-GB')}</td>
    </tr>`;

const THREAD_HEAD = html`<thead><tr><th scope="col" class="icon-col"><span class="visually-hidden">Status</span></th><th scope="col">Thread / Thread starter</th><th scope="col" class="hide-narrow last-col">Last post</th><th scope="col" class="num">Replies</th></tr></thead>`;

const threadLegend = html`<section class="block legend-block" aria-labelledby="thread-legend">
  <h2 class="thead" id="thread-legend">Icon legend</h2>
  <ul class="legend">
    ${(['active', 'quiet', 'hot', 'sticky', 'locked'] as const).map((s) => html`<li>${threadIcon(s)} ${THREAD_LABELS[s]}</li>`)}
  </ul>
</section>`;

export const forumPage = (
  ctx: Context,
  forum: Forum,
  threads: Page<Thread>,
  canStart: boolean,
  reads: ReadonlyMap<number, number>,
  nowUnix = Math.floor(Date.now() / 1000),
): PageSpec => {
  const since = newSince(ctx.user, nowUnix);
  return {
    title: threads.page > 1 ? `${forum.name} (page ${threads.page})` : forum.name,
    nav: 'forums',
    crumbs: [{ label: forum.name }],
    body: html`
${canStart ? html`<div class="actions-row"><a class="btn" href="/forum/${forum.id}/new-thread">Post new thread</a></div>` : ''}
<section class="block" aria-labelledby="forum-title">
  <div class="blockhead">
    <h1 id="forum-title" class="blockhead-title">${forum.name}</h1>
    <span class="sub">${plural(threads.total, 'thread')}</span>
  </div>
  ${forum.description && !forum.description.startsWith('Recovered from') ? html`<p class="notice">${forum.description}</p>` : ''}
  ${forum.is_archive ? html`<p class="notice">Recovered from the original Hexus.net forums. Read-only.</p>` : ''}
  <table class="threads">
    ${THREAD_HEAD}
    <tbody>
    ${
      threads.items.length === 0
        ? html`<tr><td colspan="4" class="empty">No threads yet.</td></tr>`
        : threads.items.map((t, i) => threadRow(t, i, isUnread(t.last_post_at, since, reads.get(t.id))))
    }
    </tbody>
  </table>
</section>
${pagination(`/forum/${forum.id}`, threads.page, threads.pages, 'Thread pages')}
${threadLegend}`,
  };
};

// New posts

export const newPostsPage = (ctx: Context, threads: Page<ThreadWithForum>, since: number): PageSpec => ({
  title: 'New posts',
  nav: 'new',
  crumbs: [{ label: 'New posts' }],
  body: html`
<section class="block" aria-labelledby="new-title">
  <div class="blockhead">
    <h1 id="new-title" class="blockhead-title">New posts</h1>
    <span class="sub">${plural(threads.total, 'thread')} since ${time(since)}</span>
  </div>
  <p class="notice">${
    ctx.user
      ? html`Threads with posts since your last visit that you have not read yet.`
      : html`Threads with posts in the last day. <a href="/login?next=/new">Log in</a> to see what is new since your last visit.`
  }</p>
  <table class="threads">
    ${THREAD_HEAD}
    <tbody>
    ${
      threads.items.length === 0
        ? html`<tr><td colspan="4" class="empty">Nothing new. You are all caught up.</td></tr>`
        : threads.items.map((t, i) => threadRow(t, i, true, { id: t.forum_id, name: t.forum_name }))
    }
    </tbody>
  </table>
  ${
    ctx.user
      ? html`<div class="mod-tools"><form class="inline-form" method="post" action="/new/mark-read">${csrfField(ctx)}
    <button class="btn-small" type="submit">Mark all posts read</button></form></div>`
      : ''
  }
</section>
${pagination('/new', threads.page, threads.pages, 'New post pages')}`,
});

// Thread view

const postActions = (ctx: Context, post: PostWithAuthor, thread: Thread, isFirst: boolean): Html => {
  const edit = canEditPost(ctx.user, post, thread);
  const del = canDeletePost(ctx.user, post, thread) && !isFirst;
  const report = canReport(ctx.user, post);
  if (!edit && !del && !report) return html``;
  return html`<div class="post-actions">
    ${edit ? html`<a class="btn-small" href="/post/${post.id}/edit">Edit<span class="visually-hidden"> post ${post.id}</span></a>` : ''}
    ${del ? html`<form class="inline-form" method="post" action="/post/${post.id}/delete">${csrfField(ctx)}<button class="btn-small btn-danger" type="submit">Delete<span class="visually-hidden"> post ${post.id}</span></button></form>` : ''}
    ${
      report
        ? html`<details class="report"><summary>Report<span class="visually-hidden"> post ${post.id}</span></summary>
      <form method="post" action="/post/${post.id}/report">${csrfField(ctx)}
        <label for="reason-${post.id}">Why should a moderator look at this?</label>
        <input id="reason-${post.id}" type="text" name="reason" maxlength="500" required>
        <button class="btn-small" type="submit">Send report</button>
      </form></details>`
        : ''
    }
  </div>`;
};

const subscribeBar = (ctx: Context, threadId: number, subscribed: boolean): Html =>
  html`<div class="thread-tools">${
    subscribed
      ? html`<span>You are subscribed to this thread.</span>`
      : html`<span>Subscribe to be told about new replies.</span>`
  }
  <form class="inline-form" method="post" action="/thread/${threadId}/${subscribed ? 'unsubscribe' : 'subscribe'}">${csrfField(ctx)}
    <button class="btn-small" type="submit">${subscribed ? 'Unsubscribe' : 'Subscribe'}</button></form></div>`;

const modTools = (ctx: Context, thread: ThreadWithForum, forums: readonly Forum[]): Html =>
  isModerator(ctx.user)
    ? html`<div class="mod-tools" role="group" aria-label="Moderator tools">
  <form class="inline-form" method="post" action="/thread/${thread.id}/${thread.is_locked ? 'unlock' : 'lock'}">${csrfField(ctx)}
    <button class="btn-small" type="submit">${thread.is_locked ? 'Unlock' : 'Lock'} thread</button></form>
  <form class="inline-form" method="post" action="/thread/${thread.id}/${thread.is_sticky ? 'unsticky' : 'sticky'}">${csrfField(ctx)}
    <button class="btn-small" type="submit">${thread.is_sticky ? 'Unpin' : 'Pin'} thread</button></form>
  <form class="inline-form" method="post" action="/thread/${thread.id}/move">${csrfField(ctx)}
    <label for="move-to" class="visually-hidden">Move thread to</label>
    <select id="move-to" name="forum_id">${forums.map(
      (f) =>
        html`<option value="${f.id}"${f.id === thread.forum_id ? raw(' selected') : ''}>${f.name}</option>`,
    )}</select>
    <button class="btn-small" type="submit">Move</button></form>
  <form class="inline-form" method="post" action="/thread/${thread.id}/delete">${csrfField(ctx)}
    <button class="btn-small btn-danger" type="submit">Delete thread</button></form>
</div>`
    : html``;

const authorName = (p: PostWithAuthor): Html =>
  p.user_id
    ? html`<a class="username" id="post-${p.id}-author" href="/member/${p.user_id}">${p.author}</a>`
    : p.archive_member_id
      ? html`<a class="username" id="post-${p.id}-author" href="/members/archive/${p.archive_member_id}">${p.author}</a>`
      : html`<span class="username" id="post-${p.id}-author">${p.author}</span>`;

const authorDetails = (p: PostWithAuthor): Html => {
  if (p.user_id !== null && p.author_post_count !== null) {
    return html`<dl class="userstats">
      ${p.author_joined_at !== null ? html`<dt>Join date</dt><dd>${monthYear(p.author_joined_at)}</dd>` : ''}
      ${p.author_location ? html`<dt>Location</dt><dd>${p.author_location}</dd>` : ''}
      <dt>Posts</dt><dd>${p.author_post_count.toLocaleString('en-GB')}</dd></dl>`;
  }
  if (p.archive_member_id !== null && p.archive_post_count !== null) {
    return html`<dl class="userstats">
      ${p.archive_first_post_at !== null ? html`<dt>Posting since</dt><dd>${monthYear(p.archive_first_post_at)}</dd>` : ''}
      <dt>Posts recovered</dt><dd>${p.archive_post_count.toLocaleString('en-GB')}</dd></dl>
      ${p.archive_claimed_by !== null ? html`<div class="post-count-sm"><a href="/member/${p.archive_claimed_by}">Back here now</a></div>` : ''}`;
  }
  return html``;
};

const postbit = (
  ctx: Context,
  thread: ThreadWithForum,
  p: PostWithAuthor,
  number: number,
  i: number,
  firstPostId: number | null,
): Html => {
  const posts = p.user_id !== null ? p.author_post_count : p.archive_post_count;
  return html`
  <article class="postbit ${i % 2 === 0 ? 'alt1' : 'alt2'}" id="post-${p.id}" aria-labelledby="post-${p.id}-author">
    <div class="posthead">
      <span>${time(p.created_at)}</span>
      <a href="/post/${p.id}" aria-label="Link to post ${number}">#${number}</a>
    </div>
    <div class="postrow">
      <div class="userinfo">
        ${authorName(p)}
        ${p.author_role === 'admin' || p.author_role === 'moderator' ? roleBadge(p.author_role, false) : ''}
        ${posts !== null ? rankBadge(posts) : ''}
        ${p.is_archived === 1 ? roleBadge(null, true) : ''}
        <img class="avatar" src="${p.avatar_user_id !== null && p.avatar_at !== null ? uploadedAvatarHref(p.avatar_user_id, p.avatar_at) : avatarHref(p.author)}" alt="" width="80" height="80" loading="lazy">
        ${authorDetails(p)}
      </div>
      <div class="postbody">
        <div class="postcontent">${postBody(p.body)}</div>
        ${p.user_id !== null && p.author_signature ? html`<div class="signature" role="note" aria-label="Signature">${p.author_signature}</div>` : ''}
        ${p.edited_at ? html`<p class="edited">Last edited ${time(p.edited_at)}</p>` : ''}
        ${postActions(ctx, p, thread, p.id === firstPostId)}
      </div>
    </div>
  </article>`;
};

export const threadPage = (
  ctx: Context,
  thread: ThreadWithForum,
  posts: Page<PostWithAuthor>,
  firstPostId: number | null,
  replyAllowed: boolean,
  forums: readonly Forum[],
  subscribed: boolean | null = null,
  /** The hexus.net article this thread discussed, when it was one of the news comment threads. */
  article: { readonly url: string; readonly title: string } | undefined = undefined,
): PageSpec => {
  const startIndex = (posts.page - 1) * POSTS_PER_PAGE;
  const discusses = article
    ? html`<p class="notice">Readers' comments on the hexus.net article <a href="${article.url}">${article.title}</a>.</p>`
    : html``;
  const notice = thread.is_archived
    ? html`<p class="notice">This thread was recovered from the original Hexus.net forums and is read-only.</p>`
    : thread.is_locked
      ? html`<p class="notice">This thread is locked.</p>`
      : !ctx.user
        ? html`<p class="notice"><a href="/login?next=/thread/${thread.id}">Log in</a> or <a href="/register">register</a> to reply.</p>`
        : html``;
  return {
    title: posts.page > 1 ? `${thread.title} (page ${posts.page})` : thread.title,
    nav: 'forums',
    crumbs: [{ label: thread.forum_name, href: `/forum/${thread.forum_id}` }, { label: thread.title }],
    body: html`
<section class="block" aria-labelledby="thread-title">
  <div class="blockhead">
    <h1 id="thread-title" class="blockhead-title">${thread.title}</h1>
    <span class="sub">${thread.forum_name} · ${plural(posts.total, 'post')}</span>
  </div>
  ${discusses}
  ${subscribed === null ? '' : subscribeBar(ctx, thread.id, subscribed)}
  ${posts.items.map((p, i) => postbit(ctx, thread, p, startIndex + i + 1, i, firstPostId))}
  ${modTools(ctx, thread, forums)}
</section>
${pagination(`/thread/${thread.id}`, posts.page, posts.pages, 'Post pages')}
${notice}
${
  replyAllowed
    ? html`<section class="block" aria-labelledby="reply-title">
  <h2 class="blockhead" id="reply-title">Post a reply</h2>
  <form class="stack" method="post" action="/thread/${thread.id}/reply">${csrfField(ctx)}
    <label for="reply-body">Your reply</label>
    <textarea id="reply-body" name="body" required maxlength="20000"></textarea>
    <button class="btn" type="submit">Post reply</button>
  </form>
</section>`
    : ''
}`,
  };
};

// Forms

export const newThreadPage = (
  ctx: Context,
  forum: Forum,
  error: string | null = null,
  values: { readonly title?: string; readonly body?: string } = {},
): PageSpec => ({
  title: `New thread in ${forum.name}`,
  nav: 'forums',
  crumbs: [{ label: forum.name, href: `/forum/${forum.id}` }, { label: 'New thread' }],
  body: html`
<section class="block" aria-labelledby="new-title">
  <h1 class="blockhead" id="new-title">New thread in ${forum.name}</h1>
  <form class="stack" method="post" action="/forum/${forum.id}/new-thread">${csrfField(ctx)}
    ${formError(error)}
    <label for="thread-title-input">Title</label>
    <input id="thread-title-input" type="text" name="title" maxlength="200" required value="${values.title ?? ''}">
    <label for="thread-body">Post</label>
    <textarea id="thread-body" name="body" required maxlength="20000">${values.body ?? ''}</textarea>
    <button class="btn" type="submit">Post thread</button>
  </form>
</section>`,
});

export const editPostPage = (
  ctx: Context,
  post: Post,
  thread: Thread,
  error: string | null = null,
): PageSpec => ({
  title: 'Edit post',
  nav: 'forums',
  crumbs: [{ label: thread.title, href: `/thread/${thread.id}` }, { label: 'Edit post' }],
  body: html`
<section class="block" aria-labelledby="edit-title">
  <h1 class="blockhead" id="edit-title">Edit post by ${post.author}</h1>
  <form class="stack" method="post" action="/post/${post.id}/edit">${csrfField(ctx)}
    ${formError(error)}
    <label for="edit-body">Post</label>
    <textarea id="edit-body" name="body" required maxlength="20000">${post.body}</textarea>
    <button class="btn" type="submit">Save changes</button>
    <a class="btn-small" href="/post/${post.id}">Cancel</a>
  </form>
</section>`,
});

export const registerPage = (
  ctx: Context,
  error: string | null = null,
  values: { readonly username?: string; readonly email?: string } = {},
): PageSpec => ({
  title: 'Register',
  nav: 'register',
  crumbs: [{ label: 'Register' }],
  body: html`
<div class="authform">
  <h1>Register an account</h1>
  <p>Were you on the original Hexus.net forums? You are welcome to register with your old username.</p>
  <form method="post" action="/register" novalidate>${csrfField(ctx)}
    ${formError(error)}
    <div class="honeypot" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" type="text" name="website" tabindex="-1" autocomplete="off"></div>
    <label for="reg-username">Username</label>
    <input id="reg-username" type="text" name="username" maxlength="30" required autocomplete="username" aria-describedby="reg-username-hint" value="${values.username ?? ''}">
    <p class="hint" id="reg-username-hint">2 to 30 letters, numbers, spaces, hyphens or underscores.</p>
    <label for="reg-email">Email</label>
    <input id="reg-email" type="email" name="email" required autocomplete="email" aria-describedby="reg-email-hint" value="${values.email ?? ''}">
    <p class="hint" id="reg-email-hint">Never shown to other members.</p>
    <label for="reg-password">Password</label>
    <input id="reg-password" type="password" name="password" minlength="10" required autocomplete="new-password" aria-describedby="reg-password-hint">
    <p class="hint" id="reg-password-hint">At least 10 characters.</p>
    <label for="reg-confirm">Confirm password</label>
    <input id="reg-confirm" type="password" name="confirm" minlength="10" required autocomplete="new-password">
    <button class="btn" type="submit">Register</button>
  </form>
  <p>Already registered? <a href="/login">Log in</a></p>
</div>`,
});

export const loginPage = (
  ctx: Context,
  error: string | null = null,
  next = '/',
  username = '',
): PageSpec => ({
  title: 'Log in',
  nav: 'login',
  crumbs: [{ label: 'Log in' }],
  body: html`
<div class="authform">
  <h1>Log in</h1>
  <form method="post" action="/login">${csrfField(ctx)}
    ${formError(error)}
    <input type="hidden" name="next" value="${next}">
    <label for="login-username">Username</label>
    <input id="login-username" type="text" name="username" required autocomplete="username" value="${username}">
    <label for="login-password">Password</label>
    <input id="login-password" type="password" name="password" required autocomplete="current-password">
    <button class="btn" type="submit">Log in</button>
  </form>
  <p>No account yet? <a href="/register">Register</a></p>
  <p>Forgotten your password? Ask an administrator in <a href="/forum/5">Site Feedback</a> to reset it.</p>
</div>`,
});

// Members

export const membersPage = (members: Page<User>): PageSpec => ({
  title: 'Members',
  nav: 'members',
  crumbs: [{ label: 'Members' }],
  body: html`
${memberTabs('live')}
<section class="block" aria-labelledby="members-title">
  <h1 class="blockhead" id="members-title">Members here (${members.total.toLocaleString('en-GB')})</h1>
  <table>
    <thead><tr><th scope="col">Username</th><th scope="col">Role</th><th scope="col">Joined</th><th scope="col" class="num">Posts</th></tr></thead>
    <tbody>
    ${
      members.items.length === 0
        ? html`<tr><td colspan="4" class="empty">No members yet.</td></tr>`
        : members.items.map(
            (u, i) => html`<tr class="${i % 2 === 0 ? 'alt1' : 'alt2'}">
      <td><a href="/member/${u.id}">${u.username}</a></td>
      <td>${roleBadge(u.role, false)}</td>
      <td>${time(u.joined_at)}</td>
      <td class="num">${u.post_count.toLocaleString('en-GB')}</td>
    </tr>`,
          )
    }
    </tbody>
  </table>
</section>
${pagination('/members', members.page, members.pages, 'Member pages')}`,
});

const blockForm = (ctx: Context, member: User, blocked: boolean | null): Html => {
  if (blocked === null || member.role !== 'member') return html``;
  const next = `/member/${member.id}`;
  return blocked
    ? html`<form method="post" action="/messages/blocked/${member.id}/delete">${csrfField(ctx)}<input type="hidden" name="next" value="${next}"><button class="btn-small" type="submit">Unblock ${member.username}</button></form>`
    : html`<form method="post" action="/messages/blocked">${csrfField(ctx)}<input type="hidden" name="username" value="${member.username}"><input type="hidden" name="next" value="${next}"><button class="btn-small" type="submit">Block ${member.username} from messaging you</button></form>`;
};

export const memberPage = (
  ctx: Context,
  member: User,
  original: { readonly id: number; readonly username: string; readonly post_count: number } | undefined,
  /** Whether the viewer has blocked this member; null for guests and on your own page. */
  blocked: boolean | null = null,
): PageSpec => ({
  title: member.username,
  nav: 'members',
  crumbs: [{ label: 'Members', href: '/members' }, { label: member.username }],
  body: html`
<section class="block" aria-labelledby="member-title">
  <h1 class="blockhead" id="member-title">${member.username}</h1>
  <div class="profile-head">
  <img class="avatar" src="${userAvatarHref(member)}" alt="" width="80" height="80">
  <dl class="profile">
    <dt>Role</dt><dd>${roleBadge(member.role, false)}</dd>
    <dt>Rank</dt><dd>${rankFor(member.post_count).title}</dd>
    <dt>Joined</dt><dd>${time(member.joined_at)}</dd>
    <dt>Posts</dt><dd>${member.post_count.toLocaleString('en-GB')}</dd>
    ${member.location ? html`<dt>Location</dt><dd>${member.location}</dd>` : ''}
    ${member.banned_at ? html`<dt>Status</dt><dd>Banned ${time(member.banned_at)}</dd>` : ''}
    ${
      original
        ? html`<dt>On the original Hexus</dt><dd><a href="/members/archive/${original.id}">${original.username}</a> (${plural(original.post_count, 'post')} recovered)</dd>`
        : ''
    }
  </dl>
  </div>
  ${member.about ? html`<h2 class="thead">About ${member.username}</h2><p class="about panel">${member.about}</p>` : ''}
  ${member.signature ? html`<h2 class="thead">Signature</h2><div class="panel"><div class="signature">${member.signature}</div></div>` : ''}
  ${
    ctx.user?.id === member.id
      ? html`<p class="panel"><a href="/account/profile">Edit your profile</a></p>`
      : ctx.user && member.banned_at === null
        ? html`<div class="panel member-actions"><a href="/messages/new?to=${encodeURIComponent(member.username)}">Send ${member.username} a private message</a>${blockForm(ctx, member, blocked)}</div>`
        : ''
  }
  ${
    canBan(ctx.user, member)
      ? html`<div class="mod-tools">${
          member.banned_at
            ? html`<form method="post" action="/admin/user/${member.id}/unban">${csrfField(ctx)}<button class="btn-small" type="submit">Lift ban</button></form>`
            : html`<form method="post" action="/admin/user/${member.id}/ban">${csrfField(ctx)}
              <label for="ban-reason">Ban reason</label>
              <input id="ban-reason" type="text" name="reason" maxlength="300" required>
              <button class="btn-small btn-danger" type="submit">Ban member</button></form>`
        }</div>`
      : ''
  }
</section>`,
});

// Search

const highlight = (snippet: string): Html =>
  html`${snippet.split(SNIPPET_MARKS.start).map((part, i) => {
    if (i === 0) return part;
    const [hit = '', rest = ''] = part.split(SNIPPET_MARKS.end);
    return html`<mark>${hit}</mark>${rest}`;
  })}`;

const searchQuery = (input: SearchInput): string => {
  const params = new URLSearchParams();
  if (input.q) params.set('q', input.q);
  if (input.author) params.set('author', input.author);
  if (input.forumId !== null) params.set('forum', String(input.forumId));
  if (input.titlesOnly) params.set('titles', '1');
  return params.toString();
};

const searchSummary = (input: SearchInput, total: number, forums: readonly Forum[]): string =>
  [
    plural(total, input.titlesOnly ? 'thread' : 'post'),
    input.q ? (input.titlesOnly ? `with “${input.q}” in the title` : `matching “${input.q}”`) : '',
    input.author ? `by ${input.author}` : '',
    input.forumId !== null ? `in ${forums.find((f) => f.id === input.forumId)?.name ?? 'that board'}` : '',
  ]
    .filter((p) => p.length > 0)
    .join(' ');

export const searchPage = (
  input: SearchInput,
  results: Page<SearchHit>,
  forums: readonly Forum[],
): PageSpec => {
  const asked = input.q.length > 0 || input.author.length > 0;
  return {
    title: input.q ? `Search: ${input.q}` : input.author ? `Search: posts by ${input.author}` : 'Search',
    nav: 'search',
    search: input.q,
    crumbs: [{ label: 'Search' }],
    body: html`
<section class="block" aria-labelledby="search-title">
  <h1 class="blockhead" id="search-title">Search</h1>
  <form class="search-form" method="get" action="/search" role="search" aria-label="Search the forums">
    <div class="search-fields">
      <div>
        <label for="search-q">Words</label>
        <input id="search-q" type="search" name="q" value="${input.q}" maxlength="200">
      </div>
      <div>
        <label for="search-author">Posted by</label>
        <input id="search-author" type="text" name="author" value="${input.author}" maxlength="50" autocomplete="off">
      </div>
      <div>
        <label for="search-forum">Board</label>
        <select id="search-forum" name="forum">
          <option value="">All boards</option>
          ${forums.map((f) => html`<option value="${f.id}"${f.id === input.forumId ? html` selected` : ''}>${f.name}</option>`)}
        </select>
      </div>
    </div>
    <div class="search-options">
      <label class="check"><input type="checkbox" name="titles" value="1"${input.titlesOnly ? html` checked` : ''}> Search thread titles only</label>
      <button class="btn" type="submit">Search</button>
    </div>
    <p class="hint">Give some words, a member's name, or both. With only a name you get their posts, newest first.</p>
  </form>
  ${asked ? html`<p class="notice" role="status">${searchSummary(input, results.total, forums)}</p>` : ''}
  ${
    results.items.length > 0
      ? html`<ol class="results">${results.items.map(
          (r) => html`<li class="postbit alt2"><div class="postbody">
        <a class="thread-title" href="${r.post_id === null ? `/thread/${r.thread_id}` : `/post/${r.post_id}`}">${r.thread_title}</a>
        <div class="thread-meta">${r.author}, ${time(r.created_at)} · ${r.forum_name}</div>
        ${r.snippet ? html`<p>${highlight(r.snippet)}</p>` : ''}</div></li>`,
        )}</ol>`
      : ''
  }
</section>
${asked ? pagination(`/search?${searchQuery(input)}`, results.page, results.pages, 'Result pages') : ''}`,
  };
};

// Subscriptions

export const subscriptionsPage = (ctx: Context, threads: Page<SubscribedThread>): PageSpec => ({
  title: 'Subscribed threads',
  crumbs: [{ label: 'Subscribed threads' }],
  body: html`
<section class="block" aria-labelledby="subs-title">
  <div class="blockhead">
    <h1 id="subs-title" class="blockhead-title">Subscribed threads</h1>
    <span class="sub">${plural(threads.total, 'thread')}</span>
  </div>
  <p class="notice">You follow threads you start or reply to. Threads with replies you have not read are listed first, in bold.</p>
  <table class="threads">
    <thead><tr><th scope="col" class="icon-col"><span class="visually-hidden">Status</span></th><th scope="col">Thread</th><th scope="col" class="hide-narrow last-col">Last post</th><th scope="col"><span class="visually-hidden">Unsubscribe</span></th></tr></thead>
    <tbody>
    ${
      threads.items.length === 0
        ? html`<tr><td colspan="4" class="empty">You are not following any threads. Use "Subscribe" on a thread to follow it.</td></tr>`
        : threads.items.map(
            (t, i) => html`<tr class="${i % 2 === 0 ? 'alt1' : 'alt2'}">
      <td class="icon-col">${threadIcon(threadState(t, t.updated === 1))}</td>
      <td><a class="thread-title${t.updated ? ' unread' : ''}" href="/thread/${t.id}">${t.title}</a>
        <div class="thread-meta">in <a href="/forum/${t.forum_id}">${t.forum_name}</a> · ${t.reply_count === 1 ? '1 reply' : `${t.reply_count.toLocaleString('en-GB')} replies`}</div></td>
      <td class="thread-meta hide-narrow last-col">${time(t.last_post_at)}</td>
      <td><form class="inline-form" method="post" action="/thread/${t.id}/unsubscribe">${csrfField(ctx)}
        <input type="hidden" name="next" value="/subscriptions">
        <button class="btn-small" type="submit">Unsubscribe<span class="visually-hidden"> from ${t.title}</span></button></form></td>
    </tr>`,
          )
    }
    </tbody>
  </table>
</section>
${pagination('/subscriptions', threads.page, threads.pages, 'Subscription pages')}`,
});

// Moderation

export const modPage = (
  ctx: Context,
  reports: readonly ReportView[],
  log: readonly ModLogEntry[],
): PageSpec => ({
  title: 'Moderation',
  nav: 'moderation',
  crumbs: [{ label: 'Moderation' }],
  body: html`
<section class="block" aria-labelledby="reports-title">
  <h1 class="blockhead" id="reports-title">Open reports (${reports.length})</h1>
  <table>
    <thead><tr><th scope="col">Post</th><th scope="col">Reason</th><th scope="col">Reported</th><th scope="col">Action</th></tr></thead>
    <tbody>
    ${
      reports.length === 0
        ? html`<tr><td colspan="4" class="empty">Nothing to review.</td></tr>`
        : reports.map(
            (r, i) => html`<tr class="${i % 2 === 0 ? 'alt1' : 'alt2'}">
      <td><a href="/post/${r.post_id}">${r.thread_title}</a><div class="thread-meta">by ${r.post_author}: ${r.post_body.slice(0, 160)}</div></td>
      <td>${r.reason}</td>
      <td>${r.reporter}, ${time(r.created_at)}</td>
      <td><form method="post" action="/mod/report/${r.id}/resolve">${csrfField(ctx)}<button class="btn-small" type="submit">Mark resolved</button></form></td>
    </tr>`,
          )
    }
    </tbody>
  </table>
</section>
<section class="block" aria-labelledby="log-title">
  <h2 class="blockhead" id="log-title">Moderation log</h2>
  <table>
    <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Detail</th></tr></thead>
    <tbody>
    ${
      log.length === 0
        ? html`<tr><td colspan="4" class="empty">No actions yet.</td></tr>`
        : log.map(
            (e, i) => html`<tr class="${i % 2 === 0 ? 'alt1' : 'alt2'}">
      <td>${time(e.created_at)}</td><td>${e.actor ?? 'system'}</td>
      <td>${e.action} ${e.target_type} ${e.target_id}</td><td>${e.detail}</td>
    </tr>`,
          )
    }
    </tbody>
  </table>
</section>`,
});

// Admin

export const adminPage = (
  ctx: Context,
  members: Page<User>,
  forums: readonly Forum[],
  claims: readonly ClaimView[],
): PageSpec => ({
  title: 'Admin',
  nav: 'admin',
  crumbs: [{ label: 'Admin' }],
  body: html`
${claimsSection(ctx, claims)}
<section class="block" aria-labelledby="users-title">
  <h1 class="blockhead" id="users-title">Members and roles</h1>
  <table>
    <thead><tr><th scope="col">Username</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Two-factor</th><th scope="col">Status</th></tr></thead>
    <tbody>
    ${members.items.map(
      (u, i) => html`<tr class="admin-row ${i % 2 === 0 ? 'alt1' : 'alt2'}">
      <td><a href="/member/${u.id}">${u.username}</a></td>
      <td>${u.email}</td>
      <td>${
        canChangeRole(ctx.user, u)
          ? html`<form method="post" action="/admin/user/${u.id}/role">${csrfField(ctx)}
          <label for="role-${u.id}" class="visually-hidden">Role for ${u.username}</label>
          <select id="role-${u.id}" name="role">${ROLES.map(
            (r) => html`<option value="${r}"${r === u.role ? raw(' selected') : ''}>${r}</option>`,
          )}</select>
          <button class="btn-small" type="submit">Save<span class="visually-hidden"> role for ${u.username}</span></button></form>`
          : u.role
      }</td>
      <td>${
        u.totp_enabled_at === null
          ? 'Off'
          : canChangeRole(ctx.user, u)
            ? html`On <form class="inline-form" method="post" action="/admin/user/${u.id}/reset-2fa">${csrfField(ctx)}
          <button class="btn-small" type="submit">Reset<span class="visually-hidden"> two-factor for ${u.username}</span></button></form>`
            : 'On'
      }</td>
      <td>${u.banned_at ? html`Banned: ${u.ban_reason ?? ''}` : 'Active'}</td>
    </tr>`,
    )}
    </tbody>
  </table>
</section>
${pagination('/admin', members.page, members.pages, 'Member pages')}
<section class="block" aria-labelledby="forums-title">
  <h2 class="blockhead" id="forums-title">Boards</h2>
  <table>
    <thead><tr><th scope="col">Board</th><th scope="col">Edit</th></tr></thead>
    <tbody>
    ${forums.map(
      (f, i) => html`<tr class="admin-row ${i % 2 === 0 ? 'alt1' : 'alt2'}">
      <td><a href="/forum/${f.id}">${f.name}</a>${f.is_archive ? ' (archive)' : ''}</td>
      <td><form method="post" action="/admin/forum/${f.id}">${csrfField(ctx)}
        <label for="fc-${f.id}">Category</label><input id="fc-${f.id}" type="text" name="category" value="${f.category}" required>
        <label for="fn-${f.id}">Name</label><input id="fn-${f.id}" type="text" name="name" value="${f.name}" required>
        <label for="fd-${f.id}">Description</label><input id="fd-${f.id}" type="text" name="description" value="${f.description}">
        <label for="fs-${f.id}">Order</label><input id="fs-${f.id}" type="text" inputmode="numeric" name="sort_order" value="${f.sort_order}">
        <button class="btn-small" type="submit">Save<span class="visually-hidden"> ${f.name}</span></button></form></td>
    </tr>`,
    )}
    </tbody>
  </table>
  <form class="stack" method="post" action="/admin/forum">${csrfField(ctx)}
    <h3>Add a board</h3>
    <label for="new-category">Category</label><input id="new-category" type="text" name="category" value="Community" required>
    <label for="new-name">Name</label><input id="new-name" type="text" name="name" required>
    <label for="new-description">Description</label><input id="new-description" type="text" name="description">
    <label for="new-order">Order</label><input id="new-order" type="text" inputmode="numeric" name="sort_order" value="10">
    <button class="btn" type="submit">Add board</button>
  </form>
</section>`,
});

// Static pages

export const aboutPage = (): PageSpec => ({
  title: 'About',
  crumbs: [{ label: 'About' }],
  body: html`
<section class="block" aria-labelledby="about-title">
  <h1 class="blockhead" id="about-title">About Hexus Archive @ MilesBurton.com</h1>
  <div class="postbody">
    <p>A place for former members of the Hexus.net forums to meet again and carry on the conversation. The Hexus
      forums closed to new posts in early 2025; Hexus keeps a read-only copy of its news and reviews boards at
      <a href="https://forums.hexus.net/">forums.hexus.net</a>.</p>
    <p>Boards marked as archive hold threads recovered from public copies: the Internet Archive's Wayback Machine,
      <a href="https://commoncrawl.org/">Common Crawl</a>, and the read-only copy Hexus left online. They are
      read-only and shown under their original usernames, except where Hexus's own copy shows an author as
      "deleted": that choice is kept.</p>
    <p>Pages were collected slowly, one request at a time, with a user agent that links to this page.</p>
    <p><a href="/news">News and reviews</a> lists the headlines and summaries of hexus.net's articles, which
      stopped in 2021. The articles themselves are not copied here: each entry links to hexus.net, to the Wayback
      Machine's copy, and to the forum thread where readers discussed it.</p>
    <h2>Removal requests</h2>
    <p>If one of the recovered posts is yours and you would like it removed, register and report the post, or post in
      <a href="/forum/5">Site Feedback</a>. A moderator will remove it.</p>
    <p>This site is not affiliated with Hexus or its former owners.</p>
  </div>
</section>`,
});

export const errorPage = (status: number, message: string): PageSpec => ({
  title: status === 404 ? 'Page not found' : 'Something went wrong',
  body: html`
<section class="block" aria-labelledby="error-title">
  <h1 class="blockhead" id="error-title">${status === 404 ? 'Page not found' : status === 403 ? 'Not allowed' : 'Something went wrong'}</h1>
  <div class="postbody"><p>${message}</p><p><a href="/">Back to the forums</a></p></div>
</section>`,
});
