// Stand-in for monacoSetup.js in jsdom tests. It records what the components ask Monaco to do.
export function createFakeKit() {
  const record = { editors: [], diffs: [], models: [], themes: [], failCreate: false, tabFocus: false };
  const focusListeners = new Set();

  class Model {
    constructor(value, language) {
      this.value = value;
      this.language = language;
      this.disposed = false;
      this.listeners = new Set();
    }

    getValue() { return this.value; }

    setValue(value) {
      this.value = value;
      for (const listener of [...this.listeners]) listener();
    }

    setEOL() {}
    getFullModelRange() { return 'all'; }
    pushStackElement() {}
    pushEditOperations(_selections, edits) { this.setValue(edits[0].text); }

    onDidChangeContent(listener) {
      this.listeners.add(listener);
      return { dispose: () => this.listeners.delete(listener) };
    }

    dispose() {
      // Real Monaco throws when a model is disposed while a diff editor still shows it.
      if (record.diffs.some((d) => !d.disposed && (d.model?.original === this || d.model?.modified === this))) {
        throw new Error('TextModel got disposed before DiffEditorWidget model got reset');
      }
      this.disposed = true;
    }
  }

  class Editor {
    constructor(host, options) {
      this.host = host;
      this.options = { ...options };
      this.model = null;
      this.focused = false;
      this.focusCalls = 0;
      this.disposed = false;
    }

    getModel() { return this.model; }
    setModel(model) {
      this.model = model;
      this.focused = false;
    }

    hasTextFocus() { return this.focused; }
    focus() {
      this.focused = true;
      this.focusCalls += 1;
    }

    updateOptions(options) { Object.assign(this.options, options); }
    dispose() { this.disposed = true; }
  }

  class DiffEditor extends Editor {
    constructor(host, options) {
      super(host, options);
      this.jumps = [];
    }

    goToDiff(direction) { this.jumps.push(direction); }
  }

  const monaco = {
    editor: {
      EndOfLineSequence: { LF: 0 },
      create(host, options) {
        if (record.failCreate) throw new Error('no editor here');
        const editor = new Editor(host, options);
        record.editors.push(editor);
        return editor;
      },
      createDiffEditor(host, options) {
        if (record.failCreate) throw new Error('no editor here');
        const editor = new DiffEditor(host, options);
        record.diffs.push(editor);
        return editor;
      },
      createModel(value, language) {
        const model = new Model(value, language);
        record.models.push(model);
        return model;
      },
      defineTheme: (name, theme) => record.themes.push({ name, theme }),
      setTheme() {},
    },
  };

  const setTabMovesFocus = (on) => {
    record.tabFocus = on;
    for (const listener of focusListeners) listener(on);
  };

  return {
    monaco,
    record,
    ready: Promise.resolve(),
    tabMovesFocus: () => record.tabFocus,
    setTabMovesFocus,
    onTabMovesFocus(listener) {
      focusListeners.add(listener);
      return { dispose: () => focusListeners.delete(listener) };
    },
    focusListenerCount: () => focusListeners.size,
    reset() {
      Object.assign(record, { editors: [], diffs: [], models: [], themes: [], failCreate: false, tabFocus: false });
    },
  };
}
