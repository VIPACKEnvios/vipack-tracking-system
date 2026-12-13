BEGIN;

ALTER TABLE public.confirmaciones_twilio_guias
DROP CONSTRAINT IF EXISTS confirmaciones_twilio_guias_twilio_sid_check;

ALTER TABLE public.confirmaciones_twilio_guias
ADD CONSTRAINT confirmaciones_twilio_guias_twilio_sid_check
CHECK (twilio_sid ~ '^(SM|MM)[0-9a-fA-F]{32}$');

DO $$
DECLARE
    v_funcion regprocedure;
    v_definicion text;
    v_nueva text;
BEGIN
    FOREACH v_funcion IN ARRAY ARRAY[
        'public.proteger_notificacion_guia_imagen()'::regprocedure,
        'public.conciliar_confirmaciones_guia(text)'::regprocedure
    ]
    LOOP
        v_definicion := pg_get_functiondef(v_funcion);

        v_nueva := replace(
            v_definicion,
            '^SM[a-fA-F0-9]{32}$',
            '^(SM|MM)[a-fA-F0-9]{32}$'
        );

        v_nueva := replace(
            v_nueva,
            '^SM[0-9a-fA-F]{32}$',
            '^(SM|MM)[0-9a-fA-F]{32}$'
        );

        IF position('^(SM|MM)' IN v_nueva) = 0 THEN
            RAISE EXCEPTION
                'Validacion SID no localizada: %', v_funcion;
        END IF;

        IF v_nueva <> v_definicion THEN
            EXECUTE v_nueva;
        END IF;
    END LOOP;
END $$;

COMMIT;