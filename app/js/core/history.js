// Undo/redo with JSON snapshots (up to 100). Call commit(before, key) right before a change;
// repeated commits with the same non-empty key (one drag, one slider) merge into one undo step.

export class History {
  constructor(limit = 100) { this.limit = limit; this.undoStack = []; this.redoStack = []; this.lastKey = null; }

  commit(beforeJSON, key = null) {
    if (key && key === this.lastKey && this.undoStack.length) return; // merged into the step already saved
    this.undoStack.push(beforeJSON);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
    this.lastKey = key;
  }

  /** Ends a merge run (pointer up, slider released). */
  seal() { this.lastKey = null; }

  undo(currentJSON) {
    if (!this.undoStack.length) return null;
    this.redoStack.push(currentJSON);
    this.lastKey = null;
    return this.undoStack.pop();
  }

  redo(currentJSON) {
    if (!this.redoStack.length) return null;
    this.undoStack.push(currentJSON);
    this.lastKey = null;
    return this.redoStack.pop();
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}
