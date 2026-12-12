BEGIN;

CREATE TABLE public.notificaciones_guias_imagenes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    id_cliente bigint NOT NULL
        CHECK (id_cliente > 0),

    paqueteria text NOT NULL
        CHECK (paqueteria IN ('paquetexpress', 'castores')),

    rastreo text NOT NULL,

    cantidad_bultos integer NOT NULL
        CHECK (cantidad_bultos > 0),

    servicio text NOT NULL
        CHECK (servicio IN ('domicilio', 'ocurre')),

    destino text NOT NULL
        CHECK (length(trim(destino)) BETWEEN 1 AND 250),

    telefono_destino text NOT NULL
        CHECK (telefono_destino ~ '^[0-9]{10}$'),

    sha256_imagen text NOT NULL
        CHECK (sha256_imagen ~ '^[a-f0-9]{64}$'),

    clave_evento text GENERATED ALWAYS AS (
        'guia-imagen:v1:' || paqueteria || ':' || rastreo
    ) STORED,

    fecha_autorizacion timestamptz,

    origen_autorizacion text,

    evidencia_autorizacion text,

    estado text NOT NULL DEFAULT 'pendiente'
        CHECK (
            estado IN (
                'pendiente',
                'autorizado',
                'procesando',
                'aceptado',
                'enviado',
                'entregado',
                'fallido',
                'incierto',
                'cancelado'
            )
        ),

    intentos integer NOT NULL DEFAULT 0
        CHECK (intentos BETWEEN 0 AND 1),

    clave_imagen_temporal text,

    twilio_sid text UNIQUE,

    error_codigo text,

    fecha_reserva timestamptz,

    fecha_aceptacion timestamptz,

    fecha_envio timestamptz,

    fecha_entrega timestamptz,

    imagen_eliminada_en timestamptz,

    creado_en timestamptz NOT NULL DEFAULT now(),

    actualizado_en timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT guias_imagenes_evento_unico
        UNIQUE (clave_evento),

    CONSTRAINT guias_imagenes_rastreo_valido
        CHECK (
            (
                paqueteria = 'paquetexpress'
                AND rastreo ~ '^[0-9]{12}$'
            )
            OR
            (
                paqueteria = 'castores'
                AND rastreo ~ '^[0-9]{11}$'
            )
        ),

    CONSTRAINT guias_imagenes_autorizacion_completa
        CHECK (
            estado IN ('pendiente', 'cancelado')
            OR (
                fecha_autorizacion IS NOT NULL
                AND origen_autorizacion IS NOT NULL
                AND length(trim(origen_autorizacion)) > 0
                AND evidencia_autorizacion IS NOT NULL
                AND length(trim(evidencia_autorizacion)) > 0
            )
        ),

    CONSTRAINT guias_imagenes_clave_temporal_valida
        CHECK (
            clave_imagen_temporal IS NULL
            OR clave_imagen_temporal ~
                '^guias/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(jpg|png)$'
        ),

    CONSTRAINT guias_imagenes_sid_requerido
        CHECK (
            estado NOT IN ('aceptado', 'enviado', 'entregado')
            OR twilio_sid IS NOT NULL
        ),

    CONSTRAINT guias_imagenes_reserva_requerida
        CHECK (
            estado NOT IN (
                'procesando',
                'aceptado',
                'enviado',
                'entregado',
                'fallido',
                'incierto'
            )
            OR (
                intentos = 1
                AND fecha_reserva IS NOT NULL
            )
        )
);

CREATE INDEX guias_imagenes_cliente_idx
    ON public.notificaciones_guias_imagenes (
        id_cliente,
        creado_en DESC
    );

CREATE INDEX guias_imagenes_estado_idx
    ON public.notificaciones_guias_imagenes (
        estado,
        creado_en
    );

ALTER TABLE public.notificaciones_guias_imagenes
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL
    ON TABLE public.notificaciones_guias_imagenes
    FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE
    ON TABLE public.notificaciones_guias_imagenes
    TO service_role;

CREATE FUNCTION public.reservar_notificacion_guia_imagen(
    p_id uuid,
    p_id_cliente bigint,
    p_telefono text,
    p_sha256 text
)
RETURNS SETOF public.notificaciones_guias_imagenes
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
    UPDATE public.notificaciones_guias_imagenes
    SET
        estado = 'procesando',
        intentos = 1,
        fecha_reserva = now(),
        actualizado_en = now()
    WHERE
        id = p_id
        AND id_cliente = p_id_cliente
        AND telefono_destino = p_telefono
        AND sha256_imagen = p_sha256
        AND estado = 'autorizado'
        AND intentos = 0
        AND fecha_autorizacion IS NOT NULL
        AND clave_imagen_temporal IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.consentimientos_whatsapp_clientes c
            WHERE c.id_cliente = p_id_cliente
              AND c.telefono = p_telefono
              AND c.autorizado = true
              AND c.fecha_autorizacion IS NOT NULL
              AND c.fecha_autorizacion <= clock_timestamp()
        )
    RETURNING *;
$$;

REVOKE ALL ON FUNCTION
    public.reservar_notificacion_guia_imagen(
        uuid, bigint, text, text
    )
    FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.reservar_notificacion_guia_imagen(
        uuid, bigint, text, text
    )
    TO service_role;

COMMIT;