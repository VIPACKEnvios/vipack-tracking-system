BEGIN;

ALTER TABLE public.solicitudes_clientes
ADD COLUMN IF NOT EXISTS whatsapp_autorizado
boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS whatsapp_fecha_autorizacion
timestamptz,
ADD COLUMN IF NOT EXISTS whatsapp_version_autorizacion
text;

COMMIT;