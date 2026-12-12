BEGIN;

CREATE FUNCTION public.conciliar_confirmaciones_guia(
    p_sid text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_guia public.notificaciones_guias_imagenes%ROWTYPE;
    v_evento record;
    v_estado text;
    v_procesados integer := 0;
BEGIN
    IF p_sid IS NULL
       OR p_sid !~ '^SM[0-9a-fA-F]{32}$' THEN
        RAISE EXCEPTION 'SID invalido';
    END IF;

    SELECT *
    INTO v_guia
    FROM public.notificaciones_guias_imagenes
    WHERE twilio_sid = p_sid
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN 0;
    END IF;

    IF v_guia.estado NOT IN (
        'aceptado', 'enviado', 'entregado',
        'fallido', 'incierto'
    ) THEN
        RETURN 0;
    END IF;

    FOR v_evento IN
        SELECT id, estado_twilio
        FROM public.confirmaciones_twilio_guias
        WHERE twilio_sid = p_sid
          AND procesado = false
        ORDER BY
            CASE estado_twilio
                WHEN 'delivered' THEN 1
                WHEN 'read' THEN 1
                WHEN 'failed' THEN 2
                WHEN 'undelivered' THEN 2
                WHEN 'sent' THEN 3
                ELSE 4
            END,
            id
        FOR UPDATE
    LOOP
        v_estado := CASE v_evento.estado_twilio
            WHEN 'sent' THEN 'enviado'
            WHEN 'delivered' THEN 'entregado'
            WHEN 'read' THEN 'entregado'
            WHEN 'failed' THEN 'fallido'
            WHEN 'undelivered' THEN 'fallido'
        END;

        IF (
            v_estado = 'enviado'
            AND v_guia.estado IN ('aceptado', 'incierto')
        ) OR (
            v_estado IN ('entregado', 'fallido')
            AND v_guia.estado IN (
                'aceptado', 'enviado', 'incierto'
            )
        ) THEN

            UPDATE public.notificaciones_guias_imagenes
            SET estado = v_estado
            WHERE id = v_guia.id
            RETURNING * INTO v_guia;

        ELSIF
            (
                v_guia.estado = 'fallido'
                AND v_estado = 'entregado'
            )
            OR (
                v_guia.estado = 'entregado'
                AND v_estado = 'fallido'
            )
        THEN
            -- Confirmacion contradictoria:
            -- conservar pendiente para revision.
            CONTINUE;
        END IF;

        UPDATE public.confirmaciones_twilio_guias
        SET procesado = true,
            fecha_procesamiento = now()
        WHERE id = v_evento.id;

        v_procesados := v_procesados + 1;

    END LOOP;

    RETURN v_procesados;
END;
$$;

REVOKE ALL ON FUNCTION
    public.conciliar_confirmaciones_guia(text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.conciliar_confirmaciones_guia(text)
TO service_role;

COMMIT;
