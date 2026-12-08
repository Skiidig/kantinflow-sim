import { useEffect } from 'react';

/**
 * Moves focus to the first field marked invalid after a submit that produced
 * errors. Clearing an error while the user types does not steal focus.
 */
/**
 * The batch error belongs to the radio group whenever the group is rendered.
 * Only the no-batch placeholder (where no group exists) falls back to the item
 * select so there is always a focusable, correctly described target.
 */
export function disposalBatchErrorTarget(fieldErrors, hasBatches) {
  if (!fieldErrors?.batchId) return null;
  return hasBatches ? 'disposal-batch' : 'disposal-item';
}

export function useFocusFirstInvalid(fieldErrors, formRef, focusRequestedRef) {
  useEffect(() => {
    if (!focusRequestedRef.current) return;
    focusRequestedRef.current = false;
    const first = formRef.current?.querySelector('[aria-invalid="true"]');
    first?.focus?.({ preventScroll: true });
  }, [fieldErrors, formRef, focusRequestedRef]);
}
