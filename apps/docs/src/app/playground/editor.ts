import { angular, angularLanguage } from '@codemirror/lang-angular';
import { css, cssLanguage } from '@codemirror/lang-css';
import { javascript, typescriptLanguage } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { HighlightStyle, LanguageSupport, syntaxHighlighting } from '@codemirror/language';
import { parseMixed } from '@lezer/common';
import { tags } from '@lezer/highlight';
import { EditorView } from 'codemirror';

/** TypeScript in which the `template` and `styles` of a component read as an Angular template and as CSS. */
const component = typescriptLanguage.configure({
  wrap: parseMixed((node, input) => {
    if (node.name !== 'TemplateString' || node.node.parent?.name !== 'Property') return null;
    const name = node.node.parent.firstChild!;
    const property = input.read(name.from, name.to);
    const parser = property === 'template' ? angularLanguage.parser : property === 'styles' ? cssLanguage.parser : null;

    // Without the backticks. An interpolation of the string, which a template has no use for, reads as its text.
    return parser && node.to - node.from > 2 ? { parser, overlay: [{ from: node.from + 1, to: node.to - 1 }] } : null;
  }),
});

/** The language of a file, by the extension of its name. */
function language(path: string) {
  const extension = path.slice(path.lastIndexOf('.') + 1);

  return (
    {
      ts: new LanguageSupport(component, javascript({ typescript: true }).support),
      js: javascript(),
      mjs: javascript(),
      html: angular(),
      css: css(),
      json: json(),
    }[extension] ?? []
  );
}

/** The colors of the code blocks of the docs, which follow the theme of the page. */
const syntax = (name: string) => `var(--ng-doc-syntax-${name})`;
const highlight = HighlightStyle.define([
  { tag: tags.comment, color: syntax('comment'), fontStyle: 'italic' },
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.self], color: syntax('keyword') },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.attributeValue], color: syntax('string') },
  { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.unit, tags.color], color: syntax('number') },
  { tag: [tags.typeName, tags.className, tags.namespace], color: syntax('type') },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.attributeName],
    color: syntax('function'),
  },
  { tag: tags.tagName, color: syntax('tag') },
  { tag: [tags.meta, tags.annotation], color: syntax('decorator') },
  { tag: [tags.punctuation, tags.bracket, tags.separator, tags.operator], color: syntax('punctuation') },
]);

/** The editor of a file: its language, and the look of a code block of the docs on the background of the page. */
export function editorOf(path: string, dark: boolean) {
  return [
    language(path),
    syntaxHighlighting(highlight),
    EditorView.theme(
      {
        '&': { height: '100%', color: syntax('plain'), backgroundColor: 'transparent', fontSize: '13px' },
        '&.cm-focused': { outline: 'none' },
        '.cm-scroller': { overflow: 'auto', fontFamily: 'var(--ng-doc-code-font, ui-monospace, monospace)' },
        '.cm-content': { caretColor: 'var(--ng-doc-text)' },
        '.cm-cursor': { borderLeftColor: 'var(--ng-doc-text)' },
        '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--ng-doc-text-muted)', border: 'none' },
        '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--ng-doc-base-1)' },
        '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
          backgroundColor: 'color-mix(in srgb, var(--ng-doc-primary) 25%, transparent)',
        },
        '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--ng-doc-primary) 12%, transparent)' },
        '&.cm-focused .cm-matchingBracket': {
          backgroundColor: 'transparent',
          outline: '1px solid var(--ng-doc-text-muted)',
        },
        '.cm-foldPlaceholder': { backgroundColor: 'var(--ng-doc-base-2)', border: 'none', color: 'inherit' },
        '.cm-tooltip': {
          backgroundColor: 'var(--ng-doc-base-0)',
          border: '1px solid var(--ng-doc-border-color)',
          color: 'var(--ng-doc-text)',
        },
      },
      { dark },
    ),
  ];
}
