BEGIN;

ALTER TABLE public.notificaciones_guias_imagenes
    ADD COLUMN recuperaciones_imagen integer
        NOT NULL DEFAULT 0
        CHECK (recuperaciones_imagen >= 0),
    ADD COLUMN ultima_recuperacion_imagen timestamptz;

ALTER TABLE public.notificaciones_guias_imagenes
    ADD CONSTRAINT guias_recuperacion_consistente
    CHECK (
        (
            recuperaciones_imagen = 0
            AND ultima_recuperacion_imagen IS NULL
        )
        OR (
            recuperaciones_imagen > 0
            AND ultima_recuperacion_imagen IS NOT NULL
        )
    );

CREATE OR REPLACE FUNCTION public.proteger_notificacion_guia_imagen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN

    IF TG_OP = 'INSERT' THEN

        IF NEW.estado <> 'pendiente'
            OR NEW.intentos <> 0
            OR NEW.twilio_sid IS NOT NULL
            OR NEW.fecha_reserva IS NOT NULL
            OR NEW.fecha_autorizacion IS NOT NULL
            OR NEW.origen_autorizacion IS NOT NULL
            OR NEW.evidencia_autorizacion IS NOT NULL
        THEN
            RAISE EXCEPTION
                'El registro debe iniciar pendiente'
                USING ERRCODE = '23514';
        END IF;

        RETURN NEW;

    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
        OR NEW.creado_en IS DISTINCT FROM OLD.creado_en
    THEN
        RAISE EXCEPTION
            'Identidad del registro protegida'
            USING ERRCODE = '23514';
    END IF;

    IF OLD.estado <> 'pendiente' THEN

        IF ROW(
            NEW.id_cliente,
            NEW.paqueteria,
            NEW.rastreo,
            NEW.telefono_destino,
            NEW.sha256_imagen,
            NEW.cantidad_bultos,
            NEW.servicio,
            NEW.destino,
            NEW.fecha_autorizacion,
            NEW.origen_autorizacion,
            NEW.evidencia_autorizacion
        ) IS DISTINCT FROM ROW(
            OLD.id_cliente,
            OLD.paqueteria,
            OLD.rastreo,
            OLD.telefono_destino,
            OLD.sha256_imagen,
            OLD.cantidad_bultos,
            OLD.servicio,
            OLD.destino,
            OLD.fecha_autorizacion,
            OLD.origen_autorizacion,
            OLD.evidencia_autorizacion
        ) THEN

            RAISE EXCEPTION
                'Los datos autorizados no pueden modificarse'
                USING ERRCODE = '23514';

        END IF;

    END IF;

    IF OLD.clave_imagen_temporal IS NOT NULL
        AND NEW.clave_imagen_temporal
            IS DISTINCT FROM OLD.clave_imagen_temporal
    THEN

        IF NOT (
            current_user = 'service_role'
            AND OLD.estado = 'autorizado'
            AND NEW.estado = 'autorizado'
            AND OLD.intentos = 0
            AND NEW.intentos = 0
            AND OLD.fecha_reserva IS NULL
            AND NEW.fecha_reserva IS NULL
            AND OLD.twilio_sid IS NULL
            AND NEW.twilio_sid IS NULL
            AND OLD.fecha_autorizacion IS NOT NULL
            AND OLD.imagen_eliminada_en IS NULL
            AND NEW.imagen_eliminada_en IS NULL
            AND NEW.clave_imagen_temporal IS NOT NULL
            AND NEW.sha256_imagen = OLD.sha256_imagen
            AND NEW.recuperaciones_imagen =
                OLD.recuperaciones_imagen + 1
            AND NEW.ultima_recuperacion_imagen IS NOT NULL
            AND NEW.ultima_recuperacion_imagen
                IS DISTINCT FROM OLD.ultima_recuperacion_imagen
        ) THEN

            RAISE EXCEPTION
                'Referencia multimedia protegida'
                USING ERRCODE = '23514';

        END IF;

    ELSE

        IF NEW.recuperaciones_imagen
                IS DISTINCT FROM OLD.recuperaciones_imagen
            OR NEW.ultima_recuperacion_imagen
                IS DISTINCT FROM OLD.ultima_recuperacion_imagen
        THEN

            RAISE EXCEPTION
                'Historial de recuperacion protegido'
                USING ERRCODE = '23514';

        END IF;

    END IF;

    IF OLD.twilio_sid IS NOT NULL
        AND NEW.twilio_sid IS DISTINCT FROM OLD.twilio_sid
    THEN
        RAISE EXCEPTION
            'SID de Twilio protegido'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.estado IS DISTINCT FROM OLD.estado THEN

        IF NOT (
            (OLD.estado = 'pendiente'
                AND NEW.estado IN ('autorizado', 'cancelado'))

            OR (OLD.estado = 'autorizado'
                AND NEW.estado IN ('procesando', 'cancelado'))

            OR (OLD.estado = 'procesando'
                AND NEW.estado IN (
                    'aceptado', 'fallido', 'incierto'
                ))

            OR (OLD.estado = 'aceptado'
                AND NEW.estado IN (
                    'enviado', 'entregado', 'fallido', 'incierto'
                ))

            OR (OLD.estado = 'enviado'
                AND NEW.estado IN (
                    'entregado', 'fallido', 'incierto'
                ))

            OR (OLD.estado = 'incierto'
                AND NEW.estado IN (
                    'aceptado', 'enviado', 'entregado', 'fallido'
                ))
        ) THEN

            RAISE EXCEPTION
                'Transicion de estado no permitida'
                USING ERRCODE = '23514';

        END IF;

    END IF;

    IF OLD.estado = 'pendiente'
        AND NEW.estado = 'autorizado'
        AND ROW(
            NEW.id_cliente,
            NEW.paqueteria,
            NEW.rastreo,
            NEW.telefono_destino,
            NEW.sha256_imagen,
            NEW.cantidad_bultos,
            NEW.servicio,
            NEW.destino
        ) IS DISTINCT FROM ROW(
            OLD.id_cliente,
            OLD.paqueteria,
            OLD.rastreo,
            OLD.telefono_destino,
            OLD.sha256_imagen,
            OLD.cantidad_bultos,
            OLD.servicio,
            OLD.destino
        )
    THEN
        RAISE EXCEPTION
            'No se pueden cambiar datos al autorizar'
            USING ERRCODE = '23514';
    END IF;

    IF OLD.estado = 'autorizado'
        AND NEW.estado = 'procesando'
    THEN

        IF OLD.intentos <> 0
            OR NEW.intentos <> 1
            OR NEW.fecha_reserva IS NULL
            OR OLD.clave_imagen_temporal IS NULL
        THEN
            RAISE EXCEPTION
                'Reserva invalida'
                USING ERRCODE = '23514';
        END IF;

    ELSE

        IF NEW.intentos IS DISTINCT FROM OLD.intentos
            OR NEW.fecha_reserva
                IS DISTINCT FROM OLD.fecha_reserva
        THEN
            RAISE EXCEPTION
                'Datos de reserva protegidos'
                USING ERRCODE = '23514';
        END IF;

    END IF;

    IF NEW.twilio_sid IS NOT NULL
        AND NEW.twilio_sid !~ '^SM[a-fA-F0-9]{32}$'
    THEN
        RAISE EXCEPTION
            'SID de Twilio invalido'
            USING ERRCODE = '23514';
    END IF;

    NEW.actualizado_en := now();

    RETURN NEW;

END;
$$;

CREATE FUNCTION public.recuperar_imagen_guia_autorizada(
    p_id uuid,
    p_id_cliente bigint,
    p_telefono text,
    p_sha256 text,
    p_clave_anterior text,
    p_clave_nueva text
)
RETURNS TABLE (
    id_notificacion uuid,
    recuperaciones integer
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN

    IF p_id IS NULL
        OR p_id_cliente IS NULL
        OR p_id_cliente <= 0
        OR p_telefono IS NULL
        OR p_telefono !~ '^[0-9]{10}$'
        OR p_sha256 IS NULL
        OR p_sha256 !~ '^[a-f0-9]{64}$'
        OR p_clave_anterior IS NULL
        OR p_clave_nueva IS NULL
        OR p_clave_nueva = p_clave_anterior
        OR p_clave_nueva !~
            '^guias/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(jpg|png)$'
    THEN

        RAISE EXCEPTION
            'Solicitud de recuperacion invalida'
            USING ERRCODE = '23514';

    END IF;

    RETURN QUERY

    UPDATE public.notificaciones_guias_imagenes AS n

    SET
        clave_imagen_temporal = p_clave_nueva,
        recuperaciones_imagen =
            n.recuperaciones_imagen + 1,
        ultima_recuperacion_imagen =
            clock_timestamp()

    WHERE
        n.id = p_id
        AND n.id_cliente = p_id_cliente
        AND n.telefono_destino = p_telefono
        AND n.sha256_imagen = p_sha256
        AND n.clave_imagen_temporal = p_clave_anterior
        AND n.estado = 'autorizado'
        AND n.intentos = 0
        AND n.fecha_reserva IS NULL
        AND n.twilio_sid IS NULL
        AND n.imagen_eliminada_en IS NULL
        AND n.fecha_autorizacion IS NOT NULL
        AND n.referencia_autorizacion IS NOT NULL

    RETURNING
        n.id,
        n.recuperaciones_imagen;

END;
$$;

REVOKE ALL ON FUNCTION
    public.recuperar_imagen_guia_autorizada(
        uuid, bigint, text, text, text, text
    )
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.recuperar_imagen_guia_autorizada(
        uuid, bigint, text, text, text, text
    )
TO service_role;

COMMIT;