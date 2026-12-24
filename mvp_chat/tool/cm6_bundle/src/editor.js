import { EditorState } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  undo,
  redo,
  undoDepth,
  redoDepth,
} from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import {
  defaultHighlightStyle,
  syntaxHighlighting,
  bracketMatching,
} from '@codemirror/language';

const theme = EditorView.theme(
  {
    '&': {
      height: '100%',
      fontSize: '15.5px',
      backgroundColor: '#F7F5F1',
      color: '#1C1917',
    },
    '.cm-scroller': {
      fontFamily: '"Segoe UI", "Microsoft YaHei UI", sans-serif',
      lineHeight: '1.75',
      overflow: 'auto',
    },
    '.cm-content': {
      padding: '24px 28px 56px 8px',
      caretColor: '#1C1917',
    },
    '.cm-gutters': {
      backgroundColor: '#F7F5F1',
      color: '#A8A29E',
      border: 'none',
    },
    '.cm-activeLine': { backgroundColor: 'rgba(28, 25, 23, 0.04)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
      backgroundColor: 'rgba(37, 99, 235, 0.22)',
    },
    '&.cm-focused': { outline: 'none' },
  },
  { dark: false },
);

function post(type, payload) {
  const message = JSON.stringify({ type, ...payload });
  try {
    if (window.chrome && window.chrome.webview && window.chrome.webview.postMessage) {
      window.chrome.webview.postMessage(message);
      return;
    }
  } catch (_) {}
  if (window.Cm6Bridge && typeof window.Cm6Bridge.postMessage === 'function') {
    window.Cm6Bridge.postMessage(message);
  }
}

function wrapSelection(view, left, right) {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  const insert = selected.length === 0 ? `${left}${right}` : `${left}${selected}${right}`;
  const cursor = selected.length === 0 ? from + left.length : from + insert.length;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: cursor },
  });
  view.focus();
}

function insertSnippet(view, snippet, cursorOffset) {
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: { from, to, insert: snippet },
    selection: { anchor: from + (cursorOffset ?? snippet.length) },
  });
  view.focus();
}

function createEditor(initialText) {
  let suppressChange = false;
  const view = new EditorView({
    parent: document.getElementById('editor'),
    state: EditorState.create({
      doc: initialText ?? '',
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        dropCursor(),
        rectangularSelection(),
        crosshairCursor(),
        history(),
        bracketMatching(),
        markdown(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        theme,
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged && !update.selectionSet) return;
          if (suppressChange) return;
          post('change', {
            text: update.state.doc.toString(),
            offset: update.state.selection.main.head,
            canUndo: undoDepth(update.state) > 0,
            canRedo: redoDepth(update.state) > 0,
          });
        }),
      ],
    }),
  });

  window.cm6 = {
    getText() {
      return view.state.doc.toString();
    },
    setText(text) {
      const current = view.state.doc.toString();
      if (current === text) return;
      suppressChange = true;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: text ?? '' },
        selection: { anchor: Math.min(view.state.selection.main.head, (text ?? '').length) },
      });
      suppressChange = false;
    },
    jumpTo(offset) {
      const len = view.state.doc.length;
      const pos = Math.max(0, Math.min(offset | 0, len));
      view.dispatch({
        selection: { anchor: pos },
        effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 24 }),
      });
      view.focus();
      post('change', {
        text: view.state.doc.toString(),
        offset: pos,
        canUndo: undoDepth(view.state) > 0,
        canRedo: redoDepth(view.state) > 0,
      });
    },
    focus() {
      view.focus();
    },
    undo() {
      undo(view);
    },
    redo() {
      redo(view);
    },
    bold() {
      wrapSelection(view, '**', '**');
    },
    italic() {
      wrapSelection(view, '*', '*');
    },
    unorderedList() {
      insertSnippet(view, '\n- ', 3);
    },
    orderedList() {
      insertSnippet(view, '\n1. ', 4);
    },
    link() {
      wrapSelection(view, '[', '](url)');
    },
    image() {
      const { from, to } = view.state.selection.main;
      const selected = view.state.sliceDoc(from, to);
      const snippet = selected ? `![${selected}](path)` : '![说明](path)';
      insertSnippet(view, snippet, snippet.length);
    },
    table() {
      insertSnippet(view, '\n| 列1 | 列2 |\n| --- | --- |\n|  |  |\n', 1);
    },
    horizontalRule() {
      insertSnippet(view, '\n\n---\n\n', 6);
    },
    heading(level) {
      const n = Math.max(1, Math.min(level | 0, 6));
      const prefix = `${'#'.repeat(n)} `;
      const line = view.state.doc.lineAt(view.state.selection.main.head);
      const text = line.text.replace(/^#{1,6}\s+/, '');
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: prefix + text },
        selection: { anchor: line.from + prefix.length + text.length },
      });
      view.focus();
    },
    blockquote() {
      insertSnippet(view, '\n> ', 3);
    },
    fencedCode() {
      insertSnippet(view, '\n```\n\n```\n', 5);
    },
  };

  post('ready', {
    text: view.state.doc.toString(),
    offset: view.state.selection.main.head,
    canUndo: false,
    canRedo: false,
  });
}

window.bootstrapCm6 = createEditor;
