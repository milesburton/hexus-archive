import { type Html, html } from '../html.ts';
import type { ArchiveMember, BoardCount, ClaimView, MemberPost, MemberThread } from '../members.ts';
import type { Page } from '../model.ts';
import { formatDate, pagination, plural, time } from './components.ts';
import { type Context, csrfField, type PageSpec } from './layout.ts';

const excerpt = (body: string, max = 280): string => {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

const monthYear = (unix: number | null): string =>
  unix === null ? 'unknown' : formatDate(unix).replace(/^\d+ /, '').replace(/,.*$/, '');

/** Tabs between the live members and the original ones. */
export const memberTabs = (
  current: 'live' | 'archive',
): Html => html`<nav class="tabs" aria-label="Member lists">
  <ul>
    <li>${current === 'live' ? html`<span aria-current="page">Members here</span>` : html`<a href="/members">Members here</a>`}</li>
    <li>${current === 'archive' ? html`<span aria-current="page">Original Hexus members</span>` : html`<a href="/members/archive">Original Hexus members</a>`}</li>
  </ul>
</nav>`;

export const archiveMembersPage = (members: Page<ArchiveMember>, q: string): PageSpec => ({
  title: q ? `Original members: ${q}` : 'Original Hexus members',
  nav: 'members',
  crumbs: [{ label: 'Members', href: '/members' }, { label: 'Original Hexus members' }],
  body: html`
${memberTabs('archive')}
<section class="block" aria-labelledby="archive-members-title">
  <h1 class="blockhead" id="archive-members-title">Original Hexus members (${members.total.toLocaleString('en-GB')})</h1>
  <div class="search-bar">
    <form method="get" action="/members/archive" role="search" aria-label="Find an original member">
      <label for="member-q">Name starts with</label>
      <input id="member-q" type="search" name="q" value="${q}" maxlength="50">
      <button class="btn" type="submit">Find</button>
    </form>
  </div>
  <table>
    <thead><tr><th scope="col">Username</th><th scope="col">First post</th><th scope="col">Last post</th><th scope="col" class="num">Posts</th><th scope="col" class="num">Threads</th></tr></thead>
    <tbody>
    ${
      members.items.length === 0
        ? html`<tr><td colspan="5" class="empty">No original members match.</td></tr>`
        : members.items.map(
            (m, i) => html`<tr class="${i % 2 === 0 ? 'alt1' : 'alt2'}">
      <td><a href="/members/archive/${m.id}">${m.username}</a>${m.claimed_name ? html` <span class="claimed">(now ${m.claimed_name})</span>` : ''}</td>
      <td>${monthYear(m.first_post_at)}</td>
      <td>${monthYear(m.last_post_at)}</td>
      <td class="num">${m.post_count.toLocaleString('en-GB')}</td>
      <td class="num">${m.thread_count.toLocaleString('en-GB')}</td>
    </tr>`,
          )
    }
    </tbody>
  </table>
</section>
${pagination(q ? `/members/archive?q=${encodeURIComponent(q)}` : '/members/archive', members.page, members.pages, 'Member pages')}`,
});

export type ClaimState =
  | { readonly kind: 'claimed'; readonly userId: number; readonly name: string }
  | { readonly kind: 'login' }
  | { readonly kind: 'pending-here' }
  | { readonly kind: 'pending-other'; readonly memberId: number; readonly memberName: string }
  | { readonly kind: 'has-member'; readonly memberId: number; readonly memberName: string }
  | { readonly kind: 'can-claim' };

const claimBlock = (ctx: Context, member: ArchiveMember, state: ClaimState): Html => {
  switch (state.kind) {
    case 'claimed':
      return html`<p class="notice">This member is now <a href="/member/${state.userId}">${state.name}</a> here.</p>`;
    case 'login':
      return html`<p class="notice">Were you ${member.username}? <a href="/login?next=/members/archive/${member.id}">Log in</a> or <a href="/register">register</a> under any name, then claim it here.</p>`;
    case 'pending-here':
      return html`<p class="notice" role="status">Your claim for this name is waiting for an administrator.</p>`;
    case 'pending-other':
      return html`<p class="notice">You have a claim waiting for <a href="/members/archive/${state.memberId}">${state.memberName}</a>. One claim at a time.</p>`;
    case 'has-member':
      return html`<p class="notice">Your account is already linked to <a href="/members/archive/${state.memberId}">${state.memberName}</a>.</p>`;
    case 'can-claim':
      return html`<details class="claim">
  <summary>Was this you? Claim ${member.username}</summary>
  <form class="stack" method="post" action="/members/archive/${member.id}/claim">${csrfField(ctx)}
    <p>An administrator links the name to your account once they are satisfied it was you. Say how they
    can tell: for example the email address you used on Hexus, a thread you remember, or another site where
    you use the same name. Do not post passwords.</p>
    <label for="claim-evidence">How we can tell it was you</label>
    <textarea id="claim-evidence" name="evidence" required minlength="20" maxlength="2000"></textarea>
    <button class="btn" type="submit">Send claim</button>
  </form>
</details>`;
  }
};

export const archiveMemberPage = (
  ctx: Context,
  member: ArchiveMember,
  posts: Page<MemberPost>,
  threads: readonly MemberThread[],
  boards: readonly BoardCount[],
  claim: ClaimState,
): PageSpec => ({
  title: posts.page > 1 ? `${member.username} (page ${posts.page})` : member.username,
  nav: 'members',
  crumbs: [
    { label: 'Members', href: '/members' },
    { label: 'Original Hexus members', href: '/members/archive' },
    { label: member.username },
  ],
  body: html`
<section class="block" aria-labelledby="member-title">
  <h1 class="blockhead" id="member-title">${member.username} <span class="role role-legacy">Original Hexus member</span></h1>
  <dl class="profile">
    <dt>Posts recovered</dt><dd>${member.post_count.toLocaleString('en-GB')}</dd>
    <dt>Threads started</dt><dd>${member.thread_count.toLocaleString('en-GB')}</dd>
    <dt>First post</dt><dd>${time(member.first_post_at)}</dd>
    <dt>Last post</dt><dd>${time(member.last_post_at)}</dd>
    ${
      boards.length > 0
        ? html`<dt>Posted most in</dt><dd><ul class="inline-list">${boards.map(
            (b) =>
              html`<li><a href="/forum/${b.forum_id}">${b.name}</a> (${b.posts.toLocaleString('en-GB')})</li>`,
          )}</ul></dd>`
        : ''
    }
  </dl>
  <p class="hint">Counts are of the posts recovered so far, not the member's total on the original forum.</p>
  ${claimBlock(ctx, member, claim)}
</section>
${
  threads.length > 0
    ? html`<section class="block" aria-labelledby="member-threads-title">
  <h2 class="blockhead" id="member-threads-title">Latest threads started</h2>
  <ul class="link-list">${threads.map(
    (t) =>
      html`<li><a href="/thread/${t.id}">${t.title}</a> <span class="thread-meta">${time(t.created_at)} · ${t.reply_count === 1 ? '1 reply' : `${t.reply_count.toLocaleString('en-GB')} replies`}</span></li>`,
  )}</ul>
</section>`
    : ''
}
<section class="block" aria-labelledby="member-posts-title">
  <h2 class="blockhead" id="member-posts-title">Posts, newest first</h2>
  ${
    posts.items.length === 0
      ? html`<p class="empty">No posts recovered yet.</p>`
      : html`<ol class="results">${posts.items.map(
          (p) => html`<li class="postbit alt2"><div class="postbody">
      <a class="thread-title" href="/post/${p.post_id}">${p.thread_title}</a>
      <div class="thread-meta">in <a href="/forum/${p.forum_id}">${p.forum_name}</a>, ${time(p.created_at)}</div>
      <p>${excerpt(p.body)}</p></div></li>`,
        )}</ol>`
  }
</section>
${pagination(`/members/archive/${member.id}`, posts.page, posts.pages, 'Post pages')}`,
});

/** Open claims, for the admin page. */
export const claimsSection = (ctx: Context, claims: readonly ClaimView[]): Html => html`
<section class="block" aria-labelledby="claims-title">
  <h2 class="blockhead" id="claims-title">Claims on original members (${claims.length})</h2>
  ${
    claims.length === 0
      ? html`<p class="empty">No claims waiting.</p>`
      : html`<ul class="claims">${claims.map(
          (c) => html`<li class="postbit alt1"><div class="postbody">
      <p><a href="/member/${c.user_id}">${c.user_name}</a> (joined ${time(c.user_joined_at)}) claims
      <a href="/members/archive/${c.member_id}">${c.member_name}</a> (${plural(c.member_posts, 'post')}), ${time(c.created_at)}.</p>
      <blockquote>${c.evidence}</blockquote>
      <form class="inline-form" method="post" action="/admin/claim/${c.id}/approve">${csrfField(ctx)}
        <button class="btn-small" type="submit">Approve<span class="visually-hidden"> ${c.user_name} as ${c.member_name}</span></button></form>
      <form class="inline-form" method="post" action="/admin/claim/${c.id}/reject">${csrfField(ctx)}
        <button class="btn-small btn-danger" type="submit">Reject<span class="visually-hidden"> ${c.user_name} as ${c.member_name}</span></button></form>
    </div></li>`,
        )}</ul>`
  }
</section>`;
