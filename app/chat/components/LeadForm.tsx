'use client';

import Link from 'next/link';
import { PendingButton } from '@/app/components/PendingButton';
import {
  COUNTRY_CODES, COUNTRIES, EDUCATION_LEVELS, MONTHS, CURRENT_YEAR,
  inputStyle, labelStyle, errStyle, border,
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
  const { fields, errors, submitting, serverError, set, setPhoneNumber, handleSubmit, fieldId, errorId, fieldProps } =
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
                  style={{ ...inputStyle, borderColor: border(!!errors.name) }}
                  type="text" {...fieldProps('name')} value={fields.name} onChange={set('name')}
                  placeholder="e.g. Ahmad Firdaus"
                />
                {errors.name && <p id={errorId('name')} style={errStyle}>{errors.name}</p>}
              </div>

              {/* Email */}
              <div>
                <label htmlFor={fieldId('email')} style={labelStyle}>Email {req}</label>
                <input
                  style={{ ...inputStyle, borderColor: border(!!errors.email) }}
                  type="email" {...fieldProps('email')} value={fields.email} onChange={set('email')}
                  placeholder="you@example.com"
                />
                {errors.email && <p id={errorId('email')} style={errStyle}>{errors.email}</p>}
              </div>

              {/* Phone — country code + number */}
              <div>
                <label htmlFor={fieldId('phoneNumber')} style={labelStyle}>Phone / WhatsApp {req}</label>
                <div className="lead-split-field">
                  <select
                    aria-label="Phone country code" {...fieldProps('phoneCountry')} value={fields.phoneCountry}
                    onChange={set('phoneCountry')}
                    style={{
                      ...inputStyle,
                      paddingRight: 8,
                      borderColor: border(!!errors.phoneCountry),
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
                    style={{ ...inputStyle, borderColor: border(!!errors.phoneNumber) }}
                    type="tel" {...fieldProps('phoneNumber')} value={fields.phoneNumber}
                    onChange={setPhoneNumber}
                    placeholder="12 345 6789"
                  />
                </div>
                {errors.phoneCountry && <p id={errorId('phoneCountry')} style={errStyle}>{errors.phoneCountry}</p>}
                {errors.phoneNumber && <p id={errorId('phoneNumber')} style={errStyle}>{errors.phoneNumber}</p>}
              </div>

              {/* Nationality / Country */}
              <div>
                <label htmlFor={fieldId('country')} style={labelStyle}>Nationality / Country {req}</label>
                <select
                  {...fieldProps('country')} value={fields.country}
                  onChange={set('country')}
                  style={{ ...inputStyle, borderColor: border(!!errors.country), cursor: 'pointer' }}
                >
                  <option value="">Select…</option>
                  {COUNTRIES.map((c) => (
                    <option key={c.name} value={c.name}>{c.flag} {c.name}</option>
                  ))}
                </select>
                {errors.country && <p id={errorId('country')} style={errStyle}>{errors.country}</p>}
              </div>

              {/* Education level */}
              <div>
                <label htmlFor={fieldId('educationLevel')} style={labelStyle}>Highest education level {req}</label>
                <select
                  {...fieldProps('educationLevel')} value={fields.educationLevel}
                  onChange={set('educationLevel')}
                  style={{ ...inputStyle, borderColor: border(!!errors.educationLevel), cursor: 'pointer' }}
                >
                  <option value="">Select…</option>
                  {EDUCATION_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
                {errors.educationLevel && <p id={errorId('educationLevel')} style={errStyle}>{errors.educationLevel}</p>}
              </div>

              {/* Program of interest */}
              <div>
                <label htmlFor={fieldId('programOfInterest')} style={labelStyle}>Program of interest {req}</label>
                <input
                  style={{ ...inputStyle, borderColor: border(!!errors.programOfInterest) }}
                  type="text" {...fieldProps('programOfInterest')} value={fields.programOfInterest} onChange={set('programOfInterest')}
                  placeholder="e.g. Computer Science, Business, Engineering…"
                />
                {errors.programOfInterest && <p id={errorId('programOfInterest')} style={errStyle}>{errors.programOfInterest}</p>}
              </div>

              {/* Intended intake — month + year */}
              <div>
                <label htmlFor={fieldId('intakeMonth')} style={labelStyle}>Intended intake {req}</label>
                <div className="lead-split-field">
                  <select
                    {...fieldProps('intakeMonth')} value={fields.intakeMonth}
                    onChange={set('intakeMonth')}
                    style={{
                      ...inputStyle,
                      borderColor: border(!!errors.intakeMonth),
                      cursor: 'pointer',
                    }}
                  >
                    <option value="">Month…</option>
                    {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  <input
                    style={{ ...inputStyle, width: 90, flexShrink: 0, borderColor: border(!!errors.intakeYear) }}
                    type="number" aria-label="Intended intake year" {...fieldProps('intakeYear')} value={fields.intakeYear} onChange={set('intakeYear')}
                    placeholder={String(CURRENT_YEAR)}
                    min={CURRENT_YEAR} max={CURRENT_YEAR + 6}
                  />
                </div>
                {errors.intakeMonth && <p id={errorId('intakeMonth')} style={errStyle}>{errors.intakeMonth}</p>}
                {errors.intakeYear && <p id={errorId('intakeYear')} style={errStyle}>{errors.intakeYear}</p>}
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
