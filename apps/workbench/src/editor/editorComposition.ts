import { CoreError } from '@molbench/core/document/shared';
import { t } from '@molbench/i18n';
import { OPERATIONS } from '@molbench/protocol/operations';
type Timer = Parameters<typeof clearTimeout>[0];
type Clock = { schedule?: (callback: () => void) => Timer; cancel?: typeof clearTimeout };
// All native DNA panes share one gate; only the completed edit enters the shared timeline.
export function createEditorCompositionGate<Data, Action extends object, Result>(record: (data: Data, action: Action) => Result,
  { schedule = callback => setTimeout(callback, 0), cancel = clearTimeout }: Clock = {}) {
  type Completed = Awaited<Result> | false;
  let active = false, timer: Timer | null = null;
  let pending: { data: Data; action: Action; resolve: (value: Completed | PromiseLike<Completed>) => void; reject: (reason?: unknown) => void } | null = null;
  const flush = () => {
    timer = null; active = false;
    const completed = pending; pending = null;
    if (completed) {
      const result = record(completed.data, { ...completed.action, compositionCompleted: true });
      Promise.resolve(result).then(completed.resolve, completed.reject);
    }
  };
  return {
    start() {
      if (timer !== null) { cancel(timer); flush(); }
      active = true;
    },
    end() {
      if (timer !== null) cancel(timer);
      // The final input can arrive immediately after compositionend; capture it before flushing.
      timer = schedule(flush);
    },
    change(data: Data, action: Action) {
      if (!active) return record(data, action);
      pending?.resolve(false);
      return new Promise<Completed>((resolve, reject) => { pending = { data, action, resolve, reject }; });
    },
    isActive: () => active,
    cancel() { if (timer !== null) cancel(timer); pending?.resolve(false); pending = null; active = false; timer = null; },
    dispose() { if (timer !== null) cancel(timer); pending?.resolve(false); pending = null; active = false; timer = null; },
  };
}

export function hasUncommittedSequenceInput(doc = document) {
  return [...doc.querySelectorAll<HTMLTextAreaElement>('textarea[data-collab-sequence-input]')].some(input => input.value.length > 0);
}

export function assertEditorCompositionAllowsCommand(gate: Pick<ReturnType<typeof createEditorCompositionGate>, 'isActive'> | undefined, operation: keyof typeof OPERATIONS) {
  if (gate?.isActive() && OPERATIONS[operation]?.compositionRead !== true) throw new CoreError('COMPOSITION_ACTIVE', t('collab:business.COMPOSITION_ACTIVE'));
  if (['save', 'activateDocument', 'closeDocument'].includes(operation) && hasUncommittedSequenceInput()) {
    throw new CoreError('PROJECT_FILES_FINISH_INPUT', t('collab:projectFiles.finishInput'));
  }
}

export function bindEditorCompositionEvents(gate: Pick<ReturnType<typeof createEditorCompositionGate>, 'start' | 'end' | 'cancel' | 'isActive'>, doc = document) {
  // Only the owned DNA input participates; ordinary workbench forms keep their native composition.
  const elementTarget = (target: EventTarget | null) => target instanceof Element ? target : null;
  const isDnaTarget = (target: EventTarget | null) => elementTarget(target)?.closest('[data-collab-sequence-input]');
  let composingTarget: Element | null = null;
  const start = (event: Event) => {
    if (!isDnaTarget(event.target)) return;
    composingTarget = elementTarget(event.target);
    gate.start();
  };
  const end = (event: Event) => {
    if (!isDnaTarget(event.target)) return;
    composingTarget = null;
    gate.end();
  };
  const input = (event: Event) => {
    // The canonical host buffers an insertion, so an empty composition restores its original DNA.
    const target = elementTarget(event.target);
    if (target?.matches('[data-collab-sequence-input]') && 'value' in target && target.value === '') { discard(); return; }
    if ('isComposing' in event && event.isComposing && !gate.isActive()) start(event);
  };
  const discard = () => { composingTarget = null; gate.cancel(); };
  const keydown = (event: Event) => {
    if (!isDnaTarget(event.target)) return;
    const key = 'key' in event ? event.key : undefined, code = 'keyCode' in event ? event.keyCode : undefined;
    if (key === 'Escape' || code === 27) discard();
  };
  const focusout = (event: Event) => { if (composingTarget === event.target) discard(); };
  const handlers = { compositionstart: start, compositionend: end, input, keydown, focusout };
  for (const [type, handler] of Object.entries(handlers)) doc.addEventListener(type, handler, true);
  return () => {
    for (const [type, handler] of Object.entries(handlers)) doc.removeEventListener(type, handler, true);
    discard();
  };
}
