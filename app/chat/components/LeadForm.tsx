'use client';

import {
  COUNTRY_CODES, COUNTRIES, EDUCATION_LEVELS, MONTHS, CURRENT_YEAR,
  inputStyle, labelStyle, errStyle, border,
} from './lead-form-data';
import { useLeadForm } from './use-lead-form';

interface LeadFormProps {
  guestId: string;
  onComplete: () => void;
}

const req = <span style={{ color: 'var(--danger)' }}>*</span>;

export function LeadForm({ guestId, onComplete }: LeadFormProps) {
  const { fields, errors, submitting, serverError, set, setPhoneNumber, handleSubmit } =
    useLeadForm(guestId, onComplete);

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: '24px 16px',
        overflowY: 'auto',
        background: 'var(--bg-surface)',
      }}
    >
      <div
        style={{
          width: '100%',
          marginBlock: 'auto',
          maxWidth: 500,
          background: 'var(--bg)',
          borderRadius: 14,
          border: '1px solid var(--border)',
          padding: 'clamp(16px, 6vw, 32px)',
          boxShadow: '0 2px 16px rgba(0,0,0,0.06)',
        }}
      >
        <div style={{ marginBottom: 24 }}>
          <h2 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 700, color: 'var(--text)' }}>
            Before we chat
          </h2>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--text-3)' }}>
            This is a demo. Use a fictional name and test contact details to start chatting.
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

            {/* Name */}
            <div>
              <label style={labelStyle}>Full name {req}</label>
              <input
                style={{ ...inputStyle, borderColor: border(!!errors.name) }}
                type="text" value={fields.name} onChange={set('name')}
                placeholder="e.g. Ahmad Firdaus"
              />
              {errors.name && <p style={errStyle}>{errors.name}</p>}
            </div>

            {/* Email */}
            <div>
              <label style={labelStyle}>Email {req}</label>
              <input
                style={{ ...inputStyle, borderColor: border(!!errors.email) }}
                type="email" value={fields.email} onChange={set('email')}
                placeholder="you@example.com"
              />
              {errors.email && <p style={errStyle}>{errors.email}</p>}
            </div>

            {/* Phone — country code + number */}
            <div>
              <label style={labelStyle}>Phone / WhatsApp {req}</label>
              <div className="lead-split-field">
                <select
                  value={fields.phoneCountry}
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
                  type="tel" value={fields.phoneNumber}
                  onChange={setPhoneNumber}
                  placeholder="12 345 6789"
                />
              </div>
              {(errors.phoneCountry || errors.phoneNumber) && (
                <p style={errStyle}>{errors.phoneCountry ?? errors.phoneNumber}</p>
              )}
            </div>

            {/* Nationality / Country */}
            <div>
              <label style={labelStyle}>Nationality / Country {req}</label>
              <select
                value={fields.country}
                onChange={set('country')}
                style={{ ...inputStyle, borderColor: border(!!errors.country), cursor: 'pointer' }}
              >
                <option value="">Select…</option>
                {COUNTRIES.map((c) => (
                  <option key={c.name} value={c.name}>{c.flag} {c.name}</option>
                ))}
              </select>
              {errors.country && <p style={errStyle}>{errors.country}</p>}
            </div>

            {/* Education level */}
            <div>
              <label style={labelStyle}>Highest education level {req}</label>
              <select
                value={fields.educationLevel}
                onChange={set('educationLevel')}
                style={{ ...inputStyle, borderColor: border(!!errors.educationLevel), cursor: 'pointer' }}
              >
                <option value="">Select…</option>
                {EDUCATION_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              {errors.educationLevel && <p style={errStyle}>{errors.educationLevel}</p>}
            </div>

            {/* Program of interest */}
            <div>
              <label style={labelStyle}>Program of interest {req}</label>
              <input
                style={{ ...inputStyle, borderColor: border(!!errors.programOfInterest) }}
                type="text" value={fields.programOfInterest} onChange={set('programOfInterest')}
                placeholder="e.g. Computer Science, Business, Engineering…"
              />
              {errors.programOfInterest && <p style={errStyle}>{errors.programOfInterest}</p>}
            </div>

            {/* Intended intake — month + year */}
            <div>
              <label style={labelStyle}>Intended intake {req}</label>
              <div className="lead-split-field">
                <select
                  value={fields.intakeMonth}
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
                  type="number" value={fields.intakeYear} onChange={set('intakeYear')}
                  placeholder={String(CURRENT_YEAR)}
                  min={CURRENT_YEAR} max={CURRENT_YEAR + 6}
                />
              </div>
              {(errors.intakeMonth || errors.intakeYear) && (
                <p style={errStyle}>{errors.intakeMonth ?? errors.intakeYear}</p>
              )}
            </div>

          </div>

          {serverError && (
            <p style={{ ...errStyle, marginTop: 12, textAlign: 'center' }}>{serverError}</p>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              marginTop: 24,
              width: '100%',
              padding: '12px',
              fontSize: 15,
              fontWeight: 600,
              background: submitting ? '#93c5fd' : '#2563eb',
              color: '#ffffff',
              border: 'none',
              borderRadius: 8,
              cursor: submitting ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {submitting ? 'Saving…' : 'Start chatting →'}
          </button>
        </form>
      </div>
    </div>
  );
}
