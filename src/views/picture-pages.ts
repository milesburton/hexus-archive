import { html } from '../html.ts';
import type { Tile } from '../mosaic/tiles.ts';
import { plural } from './components.ts';
import { type Context, csrfField, type PageSpec } from './layout.ts';

const tileFigure = (tile: Tile, ctx: Context, staff: boolean) => {
  const img = html`<img src="/pictures/tile/${tile.id}.jpg" width="120" height="120" loading="lazy" alt="Picture ${tile.id} from a member's post">`;
  const action = tile.hidden_at === null ? 'hide' : 'show';
  return html`
  <li class="tile${tile.hidden_at === null ? '' : ' tile-hidden'}" id="tile-${tile.id}">
    ${tile.post_id === null ? img : html`<a href="/post/${tile.post_id}">${img}</a>`}
    ${
      staff
        ? html`<form class="inline-form" method="post" action="/pictures/${tile.id}/${action}">${csrfField(ctx)}<button class="btn-small" type="submit">${action === 'hide' ? 'Hide' : 'Show again'}<span class="visually-hidden"> picture ${tile.id}</span></button></form>`
        : ''
    }
  </li>`;
};

export const picturesPage = (ctx: Context, tiles: readonly Tile[], staff: boolean): PageSpec => {
  const showing = tiles.filter((t) => t.hidden_at === null).length;
  return {
    title: "Pictures from members' posts",
    crumbs: [{ label: "Pictures from members' posts" }],
    body: html`
<section class="block" aria-labelledby="pictures-title">
  <h1 class="blockhead" id="pictures-title">Pictures from members' posts</h1>
  <div class="postbody">
    <p>The background of this site is a mosaic of ${plural(showing, 'picture')} that members posted on the Hexus
      forums: cars, computers, aircraft, animals and places. Each one links to the post it came from.</p>
    <p>Pictures of people were left out. If one of these is yours and you would like it removed, report the post it
      links to, or post in <a href="/forum/5">Site Feedback</a>, and a moderator will take it out.</p>
    ${staff ? html`<p><strong>Staff:</strong> hiding a picture takes it out of the background within a few minutes. Hidden pictures stay listed here, faded, so they can be shown again.</p>` : ''}
    ${
      tiles.length === 0
        ? html`<p>There are no pictures yet.</p>`
        : html`<ul class="tiles">${tiles.map((t) => tileFigure(t, ctx, staff))}</ul>`
    }
  </div>
</section>`,
  };
};
