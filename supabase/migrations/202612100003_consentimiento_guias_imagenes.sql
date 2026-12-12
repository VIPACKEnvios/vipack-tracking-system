BEGIN;

ALTER TABLE public.notificaciones_guias_imagenes
    ADD COLUMN referencia_autorizacion uuid,
    ADD COLUMN nombre_cliente_autorizado text;

ALTER TABLE public.notificaciones_guias_imagenes
    ADD CONSTRAINT guias_imagenes_referencia_unica
        UNIQUE (referencia_autorizacion),

    ADD CONSTRAINT guias_imagenes_nombre_autorizado_valido
        CHECK (
            nombre_cliente_autorizado IS NULL
            OR length(trim(nombre_cliente_autorizado))
                BETWEEN 1 AND 200
        ),

    ADD CONSTRAINT guias_imagenes_consentimiento_vinculado
        CHECK (
            estado IN ('pendiente', 'cancelado')
            OR (
                referencia_autorizacion IS NOT NULL
                AND nombre_cliente_autorizado IS NOT NULL
            )
        );

CREATE FUNCTION public.proteger_consentimiento_guia_imagen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN

    IF TG_OP = 'INSERT' THEN

        IF NEW.referencia_autorizacion IS NOT NULL
            OR NEW.nombre_cliente_autorizado IS NOT NULL
        THEN
            RAISE EXCEPTION
                'El consentimiento debe registrarse posteriormente'
                USING ERRCODE = '23514';
        END IF;

        RETURN NEW;

    END IF;

    IF OLD.estado <> 'pendiente' THEN

        IF NEW.referencia_autorizacion
            IS DISTINCT FROM OLD.referencia_autorizacion

            OR NEW.nombre_cliente_autorizado
                IS DISTINCT FROM OLD.nombre_cliente_autorizado
        THEN
            RAISE EXCEPTION
                'Consentimiento protegido'
                USING ERRCODE = '23514';
        END IF;

    END IF;

    IF NEW.estado = 'pendiente'
        AND (
            NEW.referencia_autorizacion IS NOT NULL
            OR NEW.nombre_cliente_autorizado IS NOT NULL
            OR NEW.fecha_autorizacion IS NOT NULL
            OR NEW.origen_autorizacion IS NOT NULL
            OR NEW.evidencia_autorizacion IS NOT NULL
        )
    THEN
        RAISE EXCEPTION
            'No se permite consentimiento parcial'
            USING ERRCODE = '23514';
    END IF;

    IF OLD.estado = 'pendiente'
        AND NEW.estado = 'autorizado'
    THEN

        IF NEW.referencia_autorizacion IS NULL
            OR NEW.nombre_cliente_autorizado IS NULL
            OR NEW.fecha_autorizacion IS NULL
            OR NEW.fecha_autorizacion >
                now() + interval '5 seconds'

            OR NEW.clave_imagen_temporal IS NULL
        THEN
            RAISE EXCEPTION
                'Consentimiento incompleto o vencido'
                USING ERRCODE = '23514';
        END IF;

        IF length(trim(NEW.origen_autorizacion))
            NOT BETWEEN 1 AND 100

            OR length(trim(NEW.evidencia_autorizacion))
                NOT BETWEEN 1 AND 500
        THEN
            RAISE EXCEPTION
                'Evidencia de consentimiento invalida'
                USING ERRCODE = '23514';
        END IF;

    END IF;

    RETURN NEW;

END;
$$;

CREATE TRIGGER proteger_consentimiento_guia_imagen_trigger
BEFORE INSERT OR UPDATE
ON public.notificaciones_guias_imagenes
FOR EACH ROW
EXECUTE FUNCTION public.proteger_consentimiento_guia_imagen();

REVOKE ALL ON FUNCTION
    public.proteger_consentimiento_guia_imagen()
FROM PUBLIC, anon, authenticated;

COMMIT;