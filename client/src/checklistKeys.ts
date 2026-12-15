// Shared keyboard behaviour for inline checklist item editing.
//
// Two behaviours Hosein asked for, applied everywhere checklist text is
// edited inline (Daily Tasks, habits/goals, shopping, library, course
// parts, Roadmap subtasks, trade checklist templates):
//
// 1. Enter / the Android keyboard's "next" action moves straight to the
//    next checklist item — no trailing space needed first. The old code
//    ignored Enter while an IME composition was active
//    (`nativeEvent.isComposing`), and Android keyboards keep the word
//    being typed in composition until a space (or punctuation) commits
//    it, so the first Enter only committed the word and did nothing.
//    The composing text is already in state via onChange, so Enter can
//    safely move focus even mid-composition. Some Android keyboards
//    swallow the Enter keydown entirely while composing and only report
//    a beforeinput "insertLineBreak"/"insertParagraph"; handling that
//    too (canceling the keydown stops beforeinput from firing, so the
//    two never double-fire) covers those keyboards.
//
// 2. Backspace on an item whose text is already empty deletes the item
//    and returns focus to the item above. Some Android keyboards send
//    keyCode 229 instead of a Backspace keydown; the beforeinput
//    "deleteContentBackward" report covers those, again without
//    double-firing because a handled keydown is preventDefault-ed.

export interface ChecklistInputLike {
  value: string;
  selectionStart: number | null;
  selectionEnd: number | null;
}

/** Enter keydown — counts even during IME composition. */
export function isChecklistEnterKey(key: string | undefined): boolean {
  return key === 'Enter';
}

/** beforeinput report of the Enter/next action (no keydown was sent). */
export function isChecklistEnterInput(
  inputType: string | undefined
): boolean {
  return inputType === 'insertLineBreak' || inputType === 'insertParagraph';
}

/**
 * Backspace (keydown `key`, or beforeinput `inputType`) on an item with
 * no text left and the caret at the very start with nothing selected.
 * Never true while the item still has text or a mid-item selection.
 */
export function isEmptyItemBackspace(
  key: string | undefined,
  inputType: string | undefined,
  input: ChecklistInputLike
): boolean {
  const isBackspace =
    key === 'Backspace' || inputType === 'deleteContentBackward';
  if (!isBackspace) return false;
  if (input.value !== '') return false;
  return input.selectionStart === 0 && input.selectionEnd === 0;
}
