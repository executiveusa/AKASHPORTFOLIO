# Kupuri Media · Resumen de decisión

## Oferta piloto

«¿Qué cambió para tu marca y qué conviene hacer hoy? Por MXN 750 te entregamos una página en español con tres hallazgos verificables, enlaces y una recomendación. Tú eliges una marca y una pregunta. Entrega en 24 horas después de confirmar el pago y el alcance.»

Precio propuesto para probar con un comprador. Sin ventas confirmadas. Antes de aceptar, calcula el tiempo de revisión y los costos de herramientas. Si la tarifa no cubre ambos, reduce el alcance o ajusta la tarifa.

## Una entrega manual

1. Acordar la pregunta y el plazo con el comprador. Cobrar por el canal habitual de Kupuri. Registrar el tiempo de inicio.
2. Buscar tres fuentes públicas. Abrir cada enlace, comprobar fecha, autor y contexto. Anotar un hecho por fuente. Si faltan pruebas, avisar al comprador. No inventar hallazgos.
3. Preparar el borrador a mano o pegar las notas en el Observatorio privado. Usar solo material público. La herramienta no comprueba enlaces ni monitorea noticias automáticamente.
4. Ivette revisa cada afirmación, corrige el texto y decide si compartirlo. La decisión en pantalla se registra cuando se solicita revisión. No se envía nada automáticamente.
5. Copiar el resumen aprobado al correo habitual. Conservar los enlaces originales. Para cada entrega anotar minutos, costo, correcciones, valoración y si hubo recompra.

### Texto para la reunión

«Pregunta del cliente [pregunta]. Fuente 1 [fecha, enlace, hecho]. Fuente 2 [fecha, enlace, hecho]. Fuente 3 [fecha, enlace, hecho]. Usa solo estas notas. Redacta tres hallazgos en español con su número de fuente, una incertidumbre y una acción recomendada para hoy. Si falta evidencia, dilo.»

### Seguimiento

«¿Qué decisión tomaste con este resumen? ¿Qué faltó? ¿Pedirías otro por MXN 750 esta semana?»

La primera señal de demanda es un pago. Probar tres entregas manuales antes de automatizar la búsqueda. Si nadie paga, revisar la oferta con el comprador.

## Engineering handoff

Use a clean checkout with Node 24. From the repository root run `npm ci`, `npm run verify` and `npm run build:control`. In apps/control-room install the isolated fixture with `npm ci --prefix tests/observatorio`. Install Python Playwright and its Chromium browser, then run `bash tests/observatorio/run.sh`. Optional CHROMIUM and SCREENSHOT variables specify paths. The harness uses loopback ports 3219 and 3220, a disposable PGlite database and deterministic model responses. It does not validate real provider quality, audio, hosting, or production access controls.

Before private staging, review migration 011 and apply to an isolated Supabase project with its standard roles. Configure AUTH_SECRET, SYNTHIA_PASSCODE, SYNTHIA_OWNER_EMAIL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and an approved LLM provider. An explicitly configured owner email grants admin rights to the passcode account. Require a unique passcode and signing secret. Test session isolation, payment-free manual review and recovery after restart. Streamed audio and live events remain process-local. Saved decisions are read from PostgreSQL. Only the latest meeting is surfaced automatically.

Release requires independent review and owner approval. Inspect remaining audit findings before exposure. The council engine is advisory across callers. Automatic dispatch, tool writes and shared expertise updates are disabled. Existing callers of the old memo endpoint may require migration. Roll back by reverting this branch and restoring the prior deployment. Retain the additive table with access restricted. Do not drop customer data.
