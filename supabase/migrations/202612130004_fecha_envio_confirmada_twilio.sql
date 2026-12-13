DO $$
DECLARE
    v_definicion text;
    v_anterior text := 'v_procesados := v_procesados + 1;';
    v_nuevo text := $codigo$

        IF v_evento.estado_twilio = 'sent'
           AND v_guia.estado IN ('enviado', 'entregado')
        THEN
            UPDATE public.notificaciones_guias_imagenes
            SET fecha_envio = COALESCE(
                fecha_envio,
                v_evento.fecha_recepcion
            )
            WHERE id = v_guia.id
              AND fecha_envio IS NULL
            RETURNING * INTO v_guia;
        END IF;

        v_procesados := v_procesados + 1;
$codigo$;
BEGIN
    SELECT pg_get_functiondef(
        'public.conciliar_confirmaciones_guia(text)'::regprocedure
    )
    INTO v_definicion;

    IF position('SET fecha_envio = COALESCE' IN v_definicion) = 0 THEN

        IF (
            length(v_definicion)
            - length(replace(v_definicion, v_anterior, ''))
        ) <> length(v_anterior) THEN
            RAISE EXCEPTION 'Funcion inesperada. Cambios cancelados.';
        END IF;

        EXECUTE replace(
            v_definicion,
            v_anterior,
            v_nuevo
        );

    END IF;
END $$;