'use client';

import Link from 'next/link';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { PendingButton } from '@/app/components/PendingButton';
import {
  COUNTRY_CODES, COUNTRIES, EDUCATION_LEVELS, MONTHS, CURRENT_YEAR,
  inputStyle, labelStyle, errStyle,
} from './lead-form-data';
import { useLeadForm } from './use-lead-form';
import { ThemeToggle } from './ThemeToggle';
import type { LeadData } from '@/lib/types';

interface LeadFormProps {
  guestId: string;
  onComplete: (lead: LeadData) => void;
}

const req = <span aria-hidden="true" style={{ color: 'var(--danger)' }}>*</span>;

export function LeadForm({ guestId, onComplete }: LeadFormProps) {
  const { fields, submitting, serverError, handleSubmit, fieldId, fieldError, fieldProps } =
    useLeadForm(guestId, onComplete);

  return (
    <main className="desk-enrollment">
      <div className="desk-enrollment-layout">
        <div className="desk-enrollment-brand">
          <Link href="/" className="desk-nav-home"><span className="desk-mark" aria-hidden="true" />Uni Desk</Link>
          <div className="desk-enrollment-photo" aria-hidden="true" />
        </div>
        <div className="desk-enrollment-form">
          <div className="desk-enrollment-intro">
            <div className="entry-form-heading">
              <h1>Add a demo profile</h1>
              <ThemeToggle />
            </div>
            <p>
              A profile is optional. Use a fictional name and test contact details. See the{' '}
              <Link href="/legal/privacy" target="_blank" rel="noopener">Privacy Notice</Link>.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <p className="required-fields-note">Fields marked with an asterisk (*) are required.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

              {/* Name */}
              <div>
                <label htmlFor={fieldId('name')} style={labelStyle}>Full name {req}</label>
                <input
                  style={inputStyle}
                  type="text" {...fieldProps('name')} value={fields.name}
                  placeholder={fieldExamples.studentName}
                />
                <FieldError {...fieldError('name')} />
              </div>

              {/* Email */}
              <div>
                <label htmlFor={fieldId('email')} style={labelStyle}>Email {req}</label>
                <input
                  style={inputStyle}
                  type="email" {...fieldProps('email')} value={fields.email}
                  placeholder="e.g. amelia.bennett@example.com"
                />
                <FieldError {...fieldError('email')} />
              </div>

              {/* Phone — country code + number */}
              <div>
                <label htmlFor={fieldId('phoneNumber')} style={labelStyle}>Phone / WhatsApp {req}</label>
                <div className="lead-split-field">
                  <select
                    aria-label="Phone country code" {...fieldProps('phoneCountry')} value={fields.phoneCountry}
                    style={{
                      ...inputStyle,
                      paddingInlineEnd: 8,
                      cursor: 'pointer',
                    }}
                  >
                    {COUNTRY_CODES.map((c) => (
                      <option key={`${c.name}-${c.dial}`} value={c.dial}>
                        {c.flag} {c.name} ({c.dial})
                      </option>
                    ))}
                  </select>
                  <input
                    style={inputStyle}
                    type="tel" {...fieldProps('phoneNumber')} value={fields.phoneNumber}
                    placeholder={fields.phoneCountry === '+44' ? '7700 900123' : 'Phone number'}
                  />
                </div>
                <FieldError {...fieldError('phoneCountry')} />
                <FieldError {...fieldError('phoneNumber')} />
              </div>

              {/* Nationality / Country */}
              <div>
                <label htmlFor={fieldId('country')} style={labelStyle}>Nationality / Country {req}</label>
                <select
                  {...fieldProps('country')} value={fields.country}
                  style={{ ...inputStyle, cursor: 'pointer' }}
                >
                  <option value="">Select…</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.name} value={c.name}>{c.flag} {c.name}</option>
                  ))}
                </select>
                <FieldError {...fieldError('country')} />
              </div>

              {/* Education level */}
              <div>
                <label htmlFor={fieldId('educationLevel')} style={labelStyle}>Highest education level {req}</label>
                <select
                  {...fieldProps('educationLevel')} value={fields.educationLevel}
                  style={{ ...inputStyle, cursor: 'pointer' }}
                >
                  <option value="">Select…</option>
                  {EDUCATION_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
                <FieldError {...fieldError('educationLevel')} />
              </div>

              {/* Program of interest */}
              <div>
                <label htmlFor={fieldId('programOfInterest')} style={labelStyle}>Program of interest {req}</label>
                <input
                  style={inputStyle}
                  type="text" {...fieldProps('programOfInterest')} value={fields.programOfInterest}
                  placeholder={fieldExamples.program}
                />
                <FieldError {...fieldError('programOfInterest')} />
              </div>

              {/* Intended intake — month + year */}
              <div>
                <label htmlFor={fieldId('intakeMonth')} style={labelStyle}>Intended intake {req}</label>
                <div className="lead-split-field">
                  <select
                    {...fieldProps('intakeMonth')} value={fields.intakeMonth}
                    style={{
                      ...inputStyle,
                      cursor: 'pointer',
                    }}
                  >
                    <option value="">Month…</option>
                    {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <input
                    style={{ ...inputStyle, width: 90, flexShrink: 0 }}
                    type="number" aria-label="Intended intake year" {...fieldProps('intakeYear')} value={fields.intakeYear}
                    placeholder={String(CURRENT_YEAR)}
                    min={CURRENT_YEAR} max={CURRENT_YEAR + 6}
                  />
                </div>
                <FieldError {...fieldError('intakeMonth')} />
                <FieldError {...fieldError('intakeYear')} />
              </div>

            </div>

            {serverError && (
              <p role="alert" style={{ ...errStyle, marginTop: 12, textAlign: 'center' }}>{serverError}</p>
            )}

            <PendingButton
              type="submit"
              pending={submitting}
              pendingLabel="Saving…"
              className="desk-primary desk-enrollment-submit"
            >
              Save profile
            </PendingButton>
          </form>
        </div>
      </div>
    </main>
  );
}
