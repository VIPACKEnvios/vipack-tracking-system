BEGIN;

DO $$
DECLARE
    v_original text;
    v_nueva text;
BEGIN
    v_original := pg_get_functiondef(
        'public.conciliar_confirmaciones_guia(text)'::regprocedure
    );

    IF position('v_evento.fecha_recepcion' IN v_original) = 0 THEN

        v_nueva := replace(
            v_original,
            'SELECT id, estado_twilio',
            'SELECT id, estado_twilio, fecha_recepcion'
        );

        v_nueva := replace(
            v_nueva,
            'SET estado = v_estado',
            'SET estado = v_estado,
                 fecha_entrega = CASE
                     WHEN v_estado = ''entregado''
                     THEN COALESCE(fecha_entrega, v_evento.fecha_recepcion)
                     ELSE fecha_entrega
                 END'
        );

        IF position('v_evento.fecha_recepcion' IN v_nueva) = 0
           OR position('SELECT id, estado_twilio, fecha_recepcion' IN v_nueva) = 0
        THEN
            RAISE EXCEPTION 'Conciliacion no localizada';
        END IF;

        EXECUTE v_nueva;
    END IF;

    v_original := pg_get_functiondef(
        'public.registrar_envio_guia_imagen()'::regprocedure
    );

    IF position('SET whatsapp_entregado = CASE' IN v_original) = 0 THEN

        v_nueva := replace(
            v_original,
            'SET estado_manual_bloqueado = CASE',
            'SET whatsapp_entregado = CASE
                 WHEN NEW.estado = ''entregado'' THEN true
                 ELSE whatsapp_entregado
             END,
             estado_manual_bloqueado = CASE'
        );

        IF v_nueva = v_original THEN
            RAISE EXCEPTION 'Sincronizacion no localizada';
        END IF;

        EXECUTE v_nueva;
    END IF;
END $$;

COMMIT;