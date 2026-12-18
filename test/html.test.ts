import { describe, expect, it } from 'vitest';
import { escapeHtml, html, htmlToString, raw } from '../src/html.ts';

describe('html', () => {
  it('escapes interpolated strings', () => {
    expect(htmlToString(html`<p>${'<script>alert("x")</script>'}</p>`)).toBe(
      '<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>',
    );
  });

  it('escapes quotes so attribute values cannot break out', () => {
    expect(htmlToString(html`<a title="${`" onmouseover="x`}">`)).toBe(
      '<a title="&quot; onmouseover=&quot;x">',
    );
    expect(escapeHtml("it's")).toBe('it&#39;s');
  });

  it('keeps nested html and raw markup unescaped', () => {
    const inner = html`<b>${'a&b'}</b>`;
    expect(htmlToString(html`<p>${inner}${raw('<br>')}</p>`)).toBe('<p><b>a&amp;b</b><br></p>');
  });

  it('flattens arrays and drops null, undefined and booleans', () => {
    expect(htmlToString(html`${['<', html`<i>`, 1]}${null}${undefined}${false}${true}`)).toBe('&lt;<i>1');
  });
});
