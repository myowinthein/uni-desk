'use client';

import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';

type FieldControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function useFieldValidation<Field extends string>(errors: Partial<Record<Field, string>>) {
  const formId = useId();
  const changed = useRef(new Set<Field>());
  const [touched, setTouched] = useState<ReadonlySet<Field>>(() => new Set());
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<Field, string>>>({});
  const pendingFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    target?.focus();
  });

  const fieldId = (field: Field) => `${formId}-${field}`;
  const fieldError = (field: Field) => ({
    id: `${fieldId(field)}-error`,
    message: (submitted || touched.has(field) ? errors[field] : undefined) ?? serverErrors[field],
  });

  function fieldProps(field: Field, setValue: (value: string) => void, helpId?: string) {
    const { id, message } = fieldError(field);
    return {
      id: fieldId(field),
      'aria-invalid': message ? true as const : undefined,
      'aria-describedby': message ? (helpId ? `${id} ${helpId}` : id) : helpId,
      onChange(event: ChangeEvent<FieldControl>) {
        changed.current.add(field);
        if (serverErrors[field]) setServerErrors(current => ({ ...current, [field]: undefined }));
        setValue(event.currentTarget.value);
      },
      onBlur() {
        if (changed.current.has(field) && !touched.has(field)) setTouched(current => new Set(current).add(field));
      },
    };
  }

  function validateForm(container: HTMLElement) {
    setSubmitted(true);
    setServerErrors({});
    const invalidIds = new Set((Object.keys(errors) as Field[]).filter(key => errors[key]).map(fieldId));
    const fields = Array.from(container.querySelectorAll<FieldControl>('input, select, textarea'));
    const invalid = fields.find(control => !control.disabled && invalidIds.has(control.id));
    if (invalid) pendingFocus.current = invalid;
    return !invalid;
  }

  function showFieldError(field: Field, message: string) {
    pendingFocus.current = document.getElementById(fieldId(field));
    setServerErrors(current => ({ ...current, [field]: message }));
  }

  function reset() {
    changed.current.clear();
    pendingFocus.current = null;
    setTouched(new Set());
    setSubmitted(false);
    setServerErrors({});
  }

  return { fieldId, fieldProps, fieldError, validateForm, showFieldError, reset };
}
