BEGIN;

CREATE TABLE public.confirmaciones_twilio_guias (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    twilio_sid text NOT NULL
        CHECK (twilio_sid ~ '^SM[0-9a-fA-F]{32}$'),
    estado_twilio text NOT NULL
        CHECK (
            estado_twilio IN (
                'sent',
                'delivered',
                'read',
                'failed',
                'undelivered'
            )
        ),
    fecha_recepcion timestamptz NOT NULL DEFAULT now(),
    fecha_procesamiento timestamptz,
    procesado boolean NOT NULL DEFAULT false,

    CONSTRAINT confirmacion_twilio_unica
        UNIQUE (twilio_sid, estado_twilio)
);

CREATE INDEX idx_confirmaciones_twilio_pendientes
ON public.confirmaciones_twilio_guias (
    twilio_sid,
    fecha_recepcion
)
WHERE procesado = false;

ALTER TABLE public.confirmaciones_twilio_guias
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.confirmaciones_twilio_guias
FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE
ON public.confirmaciones_twilio_guias
TO service_role;

COMMIT;
