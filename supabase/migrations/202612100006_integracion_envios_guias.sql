BEGIN;

ALTER TABLE public.envios
    ADD COLUMN IF NOT EXISTS id_cliente bigint,
    ADD COLUMN IF NOT EXISTS cantidad_bultos integer,
    ADD COLUMN IF NOT EXISTS destino text,
    ADD COLUMN IF NOT EXISTS servicio_entrega text,
    ADD COLUMN IF NOT EXISTS origen_registro text,
    ADD COLUMN IF NOT EXISTS id_notificacion_guia uuid;

CREATE UNIQUE INDEX IF NOT EXISTS
    envios_notificacion_guia_unica
ON public.envios (id_notificacion_guia)
WHERE id_notificacion_guia IS NOT NULL;

CREATE INDEX IF NOT EXISTS
    envios_busqueda_guia_paqueteria
ON public.envios (guia, paqueteria);

COMMIT;
