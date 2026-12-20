import { type Html, html } from '../html.ts';
import type { Page, PrivateMessage } from '../model.ts';
import { type BlockedMember, type Box, MESSAGE_LIMITS } from '../repo.ts';
import { formError, pagination, plural, postBody, time } from './components.ts';
import { type Context, csrfField, type PageSpec } from './layout.ts';

const MESSAGES_CRUMB = { label: 'Private messages', href: '/messages' } as const;

const boxTabs = (current: Box | 'new' | 'blocked'): Html => {
  const tab = (key: Box | 'new' | 'blocked', href: string, label: string): Html =>
    current === key ? html`<span aria-current="page">${label}</span>` : html`<a href="${href}">${label}</a>`;
  return html`<nav class="tabs" aria-label="Message folders">
  <ul>
    <li>${tab('inbox', '/messages', 'Inbox')}</li>
    <li>${tab('sent', '/messages/sent', 'Sent')}</li>
    <li>${tab('new', '/messages/new', 'New message')}</li>
    <li>${tab('blocked', '/messages/blocked', 'Blocked members')}</li>
  </ul>
</nav>`;
};

const messageRow = (m: PrivateMessage, box: Box, i: number): Html => {
  const unread = box === 'inbox' && m.read_at === null;
  const who =
    box === 'inbox' ? { id: m.sender_id, name: m.sender } : { id: m.recipient_id, name: m.recipient };
  return html`<tr class="${i % 2 ? 'alt2' : 'alt1'}">
    <td><a class="thread-title${unread ? ' unread' : ''}" href="/messages/${m.id}">${m.subject}</a>${unread ? html` <span class="visually-hidden">(unread)</span>` : ''}</td>
    <td><a href="/member/${who.id}">${who.name}</a></td>
    <td>${time(m.created_at)}</td>
    ${box === 'sent' ? html`<td>${m.read_at === null ? 'Not yet' : time(m.read_at)}</td>` : ''}
  </tr>`;
};

export const messagesPage = (box: Box, messages: Page<PrivateMessage>): PageSpec => {
  const title = box === 'inbox' ? 'Inbox' : 'Sent messages';
  const base = box === 'inbox' ? '/messages' : '/messages/sent';
  return {
    title,
    crumbs: box === 'inbox' ? [{ label: 'Private messages' }] : [MESSAGES_CRUMB, { label: 'Sent' }],
    body: html`
${boxTabs(box)}
<section class="block" aria-labelledby="pm-title">
  <div class="blockhead">
    <h1 id="pm-title" class="blockhead-title">${title}</h1>
    <span class="sub">${plural(messages.total, 'message')}</span>
  </div>
  <table class="threads messages">
    <thead><tr><th scope="col">Subject</th><th scope="col">${box === 'inbox' ? 'From' : 'To'}</th><th scope="col">Sent</th>${box === 'sent' ? html`<th scope="col">Read</th>` : ''}</tr></thead>
    <tbody>
    ${
      messages.items.length === 0
        ? html`<tr><td colspan="${box === 'sent' ? 4 : 3}" class="empty">${box === 'inbox' ? 'Your inbox is empty.' : 'You have not sent any messages.'}</td></tr>`
        : messages.items.map((m, i) => messageRow(m, box, i))
    }
    </tbody>
  </table>
</section>
${pagination(base, messages.page, messages.pages, `${title} pages`)}`,
  };
};

export const messagePage = (ctx: Context, m: PrivateMessage, viewerId: number): PageSpec => {
  const received = m.recipient_id === viewerId;
  return {
    title: m.subject,
    crumbs: [
      MESSAGES_CRUMB,
      ...(received ? [] : [{ label: 'Sent', href: '/messages/sent' }]),
      { label: m.subject },
    ],
    body: html`
${boxTabs(received ? 'inbox' : 'sent')}
<article class="block" aria-labelledby="pm-subject">
  <div class="blockhead"><h1 id="pm-subject" class="blockhead-title">${m.subject}</h1></div>
  <dl class="pm-meta panel">
    <dt>From</dt><dd><a href="/member/${m.sender_id}">${m.sender}</a></dd>
    <dt>To</dt><dd><a href="/member/${m.recipient_id}">${m.recipient}</a></dd>
    <dt>Sent</dt><dd>${time(m.created_at)}</dd>
  </dl>
  <div class="postcontent pm-body">${postBody(m.body)}</div>
  <div class="mod-tools">
    ${received ? html`<a class="btn-small" href="/messages/new?reply=${m.id}">Reply</a>` : ''}
    <form class="inline-form" method="post" action="/messages/${m.id}/delete">${csrfField(ctx)}
      <button class="btn-small" type="submit">Delete</button></form>
  </div>
</article>`,
  };
};

export type Draft = { readonly to: string; readonly subject: string; readonly body: string };

export const composePage = (ctx: Context, draft: Draft, error: string | null = null): PageSpec => ({
  title: 'New message',
  crumbs: [MESSAGES_CRUMB, { label: 'New message' }],
  body: html`
${boxTabs('new')}
<div class="authform">
  <h1>New private message</h1>
  <form method="post" action="/messages/new">${csrfField(ctx)}
    ${formError(error)}
    <label for="pm-to">To</label>
    <input id="pm-to" type="text" name="to" required maxlength="50" autocomplete="off" value="${draft.to}" aria-describedby="pm-to-hint">
    <p class="hint" id="pm-to-hint">The member's user name on this site. Original Hexus members can be messaged once they have joined and claimed their name.</p>
    <label for="pm-subject">Subject</label>
    <input id="pm-subject" type="text" name="subject" required maxlength="${MESSAGE_LIMITS.subject}" value="${draft.subject}">
    <label for="pm-body">Message</label>
    <textarea id="pm-body" name="body" required maxlength="${MESSAGE_LIMITS.body}" aria-describedby="pm-body-hint">${draft.body}</textarea>
    <p class="hint" id="pm-body-hint">Up to ${MESSAGE_LIMITS.body.toLocaleString('en-GB')} characters. Start a line with "&gt; " to quote.</p>
    <button class="btn" type="submit">Send message</button>
  </form>
</div>`,
});

export const blockedPage = (
  ctx: Context,
  blocked: readonly BlockedMember[],
  error: string | null = null,
  name = '',
): PageSpec => ({
  title: 'Blocked members',
  crumbs: [MESSAGES_CRUMB, { label: 'Blocked members' }],
  body: html`
${boxTabs('blocked')}
<section class="block" aria-labelledby="blocked-title">
  <div class="blockhead">
    <h1 id="blocked-title" class="blockhead-title">Blocked members</h1>
    <span class="sub">${plural(blocked.length, 'member')}</span>
  </div>
  <p class="panel">Blocked members cannot send you private messages, and messages they sent before are
  hidden from your inbox until you unblock them. They are not told. Moderators and administrators
  cannot be blocked, so notices from the staff always reach you.</p>
  <table class="threads">
    <thead><tr><th scope="col">Member</th><th scope="col">Blocked</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
    <tbody>
    ${
      blocked.length === 0
        ? html`<tr><td colspan="3" class="empty">You have not blocked anyone.</td></tr>`
        : blocked.map(
            (b, i) => html`<tr class="${i % 2 ? 'alt2' : 'alt1'}">
      <td><a href="/member/${b.id}">${b.username}</a></td>
      <td>${time(b.created_at)}</td>
      <td><form method="post" action="/messages/blocked/${b.id}/delete">${csrfField(ctx)}<button class="btn-small" type="submit">Unblock<span class="visually-hidden"> ${b.username}</span></button></form></td>
    </tr>`,
          )
    }
    </tbody>
  </table>
</section>
<div class="authform">
  <h2>Block a member</h2>
  <form method="post" action="/messages/blocked">${csrfField(ctx)}
    ${formError(error)}
    <label for="block-name">User name</label>
    <input id="block-name" type="text" name="username" required maxlength="50" autocomplete="off" value="${name}">
    <button class="btn" type="submit">Block</button>
  </form>
</div>`,
});
