'use client';
import { useState } from 'react';
import { useFieldValidation } from '@/app/components/use-field-validation';
import type { LeadData } from '@/lib/types';
import { validate, type FormFields, type FieldKey } from './lead-form-data';

const EMPTY_FIELDS: FormFields = {
  name: '', email: '', phoneCountry: '+60', phoneNumber: '',
  country: '', educationLevel: '', programOfInterest: '',
  intakeMonth: '', intakeYear: '',
};

export function useLeadForm(guestId: string | null, onSuccess: (lead: LeadData) => void) {
  const [fields, setFields] = useState<FormFields>(EMPTY_FIELDS);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');
  const validation = useFieldValidation<FieldKey>(validate(fields));
  const fieldProps = (key: FieldKey) => ({
    required: true,
    ...validation.fieldProps(key, value => setFields(current => ({
      ...current, [key]: key === 'phoneNumber' ? value.replace(/\D/g, '') : value,
    }))),
  });

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setServerError('');
    if (submitting || !validation.validateForm(e.currentTarget)) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestId,
          name: fields.name.trim(),
          email: fields.email.trim(),
          phone: `${fields.phoneCountry} ${fields.phoneNumber.trim()}`,
          country: fields.country,
          educationLevel: fields.educationLevel,
          programOfInterest: fields.programOfInterest.trim(),
          intendedIntake: `${fields.intakeMonth} ${fields.intakeYear.trim()}`,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        setServerError(data.error ?? 'Something went wrong. Please try again.');
        return;
      }
      const { lead } = await res.json() as { lead: LeadData };
      onSuccess(lead);
    } catch {
      setServerError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return { fields, submitting, serverError, handleSubmit, fieldProps, fieldId: validation.fieldId, fieldError: validation.fieldError };
}
