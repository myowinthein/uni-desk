CREATE TABLE public.platform_gemini_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  model_id text
);
