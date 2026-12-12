BEGIN;

CREATE OR REPLACE FUNCTION public.registrar_envio_guia_imagen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_paqueteria text;
    v_existentes bigint;
BEGIN

    IF NEW.estado NOT IN (
        'procesando', 'aceptado', 'enviado',
        'entregado', 'fallido', 'incierto'
    ) THEN
        RETURN NEW;
    END IF;

    IF NEW.estado <> 'procesando' THEN
        UPDATE public.envios
        SET estado_manual_bloqueado = CASE
            WHEN NEW.estado IN ('enviado', 'entregado')
                THEN false
            ELSE estado_manual_bloqueado
        END,
        ultimo_whatsapp = CASE NEW.estado
            WHEN 'aceptado' THEN 'Guia aceptada por Twilio'
            WHEN 'enviado' THEN 'Guia enviada'
            WHEN 'entregado' THEN 'WhatsApp entregado'
            WHEN 'fallido' THEN 'Notificacion fallida'
            WHEN 'incierto' THEN 'Pendiente de conciliacion'
        END
        WHERE id_notificacion_guia = NEW.id;

        RETURN NEW;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.envios
        WHERE id_notificacion_guia = NEW.id
    ) THEN
        RETURN NEW;
    END IF;

    v_paqueteria := upper(NEW.paqueteria);

    LOCK TABLE public.envios
        IN SHARE ROW EXCLUSIVE MODE;

    IF EXISTS (
        SELECT 1
        FROM public.envios
        WHERE id_notificacion_guia = NEW.id
    ) THEN
        RETURN NEW;
    END IF;

    SELECT count(*)
    INTO v_existentes
    FROM public.envios e
    WHERE regexp_replace(
        upper(e.paqueteria),
        '[^A-Z0-9]', '', 'g'
    ) = v_paqueteria
    AND EXISTS (
        SELECT 1
        FROM regexp_split_to_table(
            e.guia, '[,;|[:space:]]+'
        ) AS g(numero)
        WHERE g.numero = NEW.rastreo
    );

    IF v_existentes > 0 THEN
        RAISE EXCEPTION
            'Guia existente: requiere conciliacion';
    END IF;

    INSERT INTO public.envios (
        cliente,
        telefono_whatsapp,
        pedido,
        guia,
        paqueteria,
        pdf,
        estatus_actual,
        ultimo_whatsapp,
        entregado,
        fecha_envio,
        fecha_ultima_revision,
        ultimo_estado_enviado,
        estado_manual_bloqueado,
        id_cliente,
        cantidad_bultos,
        destino,
        servicio_entrega,
        origen_registro,
        id_notificacion_guia
    )
    VALUES (
        NEW.nombre_cliente_autorizado,
        '521' || NEW.telefono_destino,
        'GUIA POR IMAGEN',
        NEW.rastreo,
        v_paqueteria,
        '',
        'En espera',
        'Notificacion en proceso',
        false,
        timezone('UTC', now()),
        timezone('UTC', now()),
        '',
        true,
        NEW.id_cliente,
        NEW.cantidad_bultos,
        NEW.destino,
        NEW.servicio,
        'GUIAS_IMAGENES',
        NEW.id
    );

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION
    public.registrar_envio_guia_imagen()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_registrar_envio_guia_imagen
AFTER UPDATE OF estado
ON public.notificaciones_guias_imagenes
FOR EACH ROW
EXECUTE FUNCTION public.registrar_envio_guia_imagen();

COMMIT;
