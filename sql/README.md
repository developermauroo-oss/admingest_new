# SQL versionado — núcleo simple

AdminGes usa SQL manual ejecutado desde **Supabase > SQL Editor**.

Para un proyecto Supabase nuevo, ejecuta `ADMINGES_V1_SCHEMA.sql` y después `BOOTSTRAP_FIRST_OWNER.sql`. El esquema consolidado se genera con `node scripts/build-v1-schema.mjs`. Conserva las versiones base hasta 044 y omite los SQL de marcación y biometría.

Orden histórico del núcleo:

```text
001_reset_nucleo.sql
002_inventario_snapshots_kardex.sql
003_inventario_multiubicacion.sql
004_inventario_stock_filtros_series.sql
005_registro_ventas_jornada.sql
006_ventas_cuotas_equipo_diario.sql
007_cerrar_jornadas_pendientes.sql
008_metodos_pago_configurables.sql
009_ventas_historial_reversa_ultimo_precio.sql
010_cierre_formal_reporte_dia_venta.sql
011_cuota_diaria_tienda.sql
012_cuota_mensual_ciclo_comercial.sql
013_cuotas_ar_eco_pct_laminas_monto.sql
014_inicio_automatico_equipo_jornada.sql
015_trade_in_comisiones_metodos_pago.sql
016_regalos_acc_wea_precio_cero.sql
017_sc_plus_intangible.sql
018_arquitectura_organizacional.sql
019_roles_permisos_rls.sql
020_asistencia_estructura.sql
021_asistencia_motor.sql
022_administracion_owner.sql
023_personal_tiendas_equipos.sql
024_autoregistro_personas.sql
025_personas_crud_busqueda.sql
026_zonas_encargados.sql
027_personas_autorizaciones.sql
028_reparar_rpc_zonas.sql (solo si SQL 026 figura aplicado pero falta owner_save_zone)
029_reparar_zonas_completo.sql (reparación idempotente de una aplicación parcial de 026/028)
030_tiendas_equipo_personas.sql
031_snapshot_asignaciones_owner.sql
032_registro_autorizado.sql
```

## 001

Crea el núcleo base: puestos, personas, productos, ventas, cuotas y la
estructura inicial de inventario.

## 002

Convierte Inventario al modelo canónico por snapshots:

- `inventory_snapshots`
- `inventory_snapshot_items`
- `inventory_serial_registry`
- `inventario_kardex`
- bucket privado `inventory-snapshots`
- RPC transaccional `apply_inventory_snapshot`
- vista `inventario_stock` basada en el último snapshot aplicado

## 003

Habilita correctamente inventario multiubicación:

- un SKU puede coexistir en Stock, Exhibición, Devoluciones y Tránsito
- una serie/IMEI sigue siendo única
- no serializados se concilian por SKU + almacén + ubicación
- cambios de ubicación generan traslados en Kardex
- la vista `inventario_stock` devuelve una fila por SKU + ubicación

## 004

Amplía `inventario_stock` para la vista filtrable:

- expone categoría principal y subcategoría comercial
- expone las series/IMEIs por SKU + ubicación como `text[]`
- permite búsqueda local por nombre, SKU o IMEI sin crear filas duplicadas

El Excel aplicado es el estado canónico. El Kardex es el libro histórico que
explica entradas, salidas y traslados; no se usa como fuente para reconstruir el
stock vigente.

Para consultar versiones:

```sql
select version, name, applied_at
from public.app_sql_versions
order by version;
```

No editar un SQL ya aplicado. Los siguientes cambios deben usar
`005_...`, `006_...`, etc.


## 005

Agrega el flujo operativo de Ventas:

- `jornadas_venta`: una jornada diaria abierta/cerrada
- `jornada_personal`: personal disponible y turno activo
- `venta_pagos`: pagos simples y mixtos
- extiende `ventas` y `venta_detalles` para auditoría de SKU/serie/ubicación
- RPC `open_sales_day`, `set_sales_shift`, `close_sales_day`, `register_sale`
- cada venta genera una salida en `inventario_kardex`
- `inventario_stock` conserva el físico del snapshot y descuenta ventas posteriores para disponibilidad operativa
- la reconciliación evita duplicar como "salida pendiente" una venta ya registrada


## 006

Amplía la apertura diaria de Ventas:

- Personal distingue `puede_vender`, `is_active` y `estado_laboral = activo/vacaciones`
- agrega el puesto `Supervisor`
- la jornada guarda cuota AMT, cuota Láminas y cuota SC+
- la apertura selecciona el equipo disponible, si vende ese día y su hora programada
- un supervisor puede estar disponible y decidirse por día si participa en ventas
- el turno solo puede iniciarse para personal programado, activo y no de vacaciones
- una venta solo puede asignarse a alguien habilitado para vender, marcado `vende_hoy` y con turno activo


## 007

Permite cerrar desde la interfaz cualquier jornada que haya quedado abierta,
incluidas jornadas creadas antes de SQL 006 y que no llegaron a configurarse
con cuotas/equipo.


## 008

Convierte los medios de pago en configuración persistente:

- crea `metodos_pago` con opciones activas/inactivas y orden
- si un método ya tiene ventas, se conserva para mantener el histórico
- `venta_pagos.metodo` referencia el catálogo en vez de una lista fija
- `register_sale` acepta únicamente métodos activos al confirmar una venta
- mantiene los métodos iniciales: Efectivo, Tarjeta, Yape, Plin y Transferencia


## 009

Completa el núcleo auditable de Ventas:

- `ultimo_precio_venta` conserva el último precio de una venta confirmada por producto
- `ventas_historial_resumen` expone un resumen filtrable sin multiplicar detalles/pagos
- `reverse_sale` anula una venta de forma transaccional y escribe la entrada correspondiente en Kardex
- Kardex incorpora el tipo `anulacion_venta`
- el stock operativo reincorpora reversas hechas después del último snapshot
- una venta anulada deja de participar en stock vendido y en el último precio sugerido


## 010

Formaliza el cierre de un Día de venta:

- persiste un snapshot del reporte en `jornada_cierre_reportes`
- persiste quiebres por HHP Serie S/A/Z, Tablets, WEA y Láminas
- calcula automáticamente las unidades vendidas por grupo
- registra comentarios/feedback del cierre
- guarda cuota, venta y cumplimiento de AMT, Láminas y SC+
- `close_sales_day_with_report` guarda reporte, cierra jornada y finaliza turnos en una única transacción
- la clasificación SQL prioriza categoría principal para no confundir accesorios `CASE GALAXY A57` con celulares Serie A


## 011

Implementa la cuota diaria única de tienda:

- crea `cuotas_tienda_diarias` con AMT, Láminas y SC+
- una fecha tiene una sola cuota de tienda
- la cuota puede editarse mientras el día no haya sido abierto/configurado
- `save_daily_store_quota` valida y guarda la cuota manual
- al abrir/configurar una jornada, un trigger sincroniza automáticamente la cuota central
- realiza backfill de jornadas configuradas existentes
- la jornada conserva su propio snapshot para que el histórico no cambie retroactivamente


## 012

Implementa la cuota mensual por ciclo comercial de 4 o 5 semanas. AMT se compone de HHP FP (Series S/Z), HHP MASS (Serie A), TABS y ACC. Guarda días planificados por vendedor, distribuye cuotas proporcionalmente y expone métricas confirmadas para Seguimiento mensual. AR = (unidades HHP + TABS) / ACC sin WEA. ECO = (unidades HHP + TABS) / WEA.


## 013

Corrige la unidad y las metas comerciales:

- Láminas pasa a manejarse como monto en soles en cuota diaria, jornada, cierre y cuota mensual
- AR y ECO se guardan como metas porcentuales de 0 a 100
- AR/ECO no se prorratean por días: cada vendedor recibe el mismo porcentaje objetivo del ciclo
- el cierre diario calcula venta de Láminas por subtotal vendido
- las firmas RPC de apertura, cuota diaria y cuota mensual se actualizan para aceptar valores monetarios de Láminas

## 014

Inicia automaticamente a todo el equipo disponible al abrir/configurar
una jornada. El inicio se registra en la misma transaccion que la apertura
y se habilita la venta sin tener que iniciar turnos individuales.
La hora programada se conserva como dato de planificacion.
Regulariza jornadas que ya estuvieran abiertas y configuradas;
las jornadas cerradas no se modifican.
Se retiran los controles y el acceso RPC de inicio/fin individual.
El cierre de jornada sigue finalizando a todo el equipo.

## 015

- Preserva los códigos de todos los medios de pago existentes.
- Marca como Trade-in el método existente por código/nombre o lo crea si no existe.
- Añade `es_trade_in` a `metodos_pago`; la opción se puede desactivar
  pero sus pagos históricos continúan formando parte del indicador.
- Añade a la cuota mensual `cuota_trade_in_unds` en unidades HHP FP y un
  RPC transaccional que guarda todas las cuotas del mes y Trade-in juntos.
- La participación Trade-in es `HHP FP con pago Trade-in / HHP FP total`.
  La cuota está en unidades y su cumplimiento = unidades logradas / unidades meta.
- Las transacciones de pago mixto cuentan la venta HHP FP **una vez**, siempre
  que contengan al menos un pago Trade-in positivo.
- Tras ejecutar 015, configurar la meta Trade-in desde **Cuotas > Cuota mensual**.
- Gestionar los métodos en **Configuraciones > Métodos de pago**.

## 016

Registra productos ACC y WEA con precio unitario **S/ 0.00** como
entregas de regalo. Las unidades permanecen en las ventas confirmadas y
generan la salida normal de stock en Kardex.

- **Regalo junto a una venta pagada:** el regalo figura con subtotal cero
  y los pagos deben igualar la suma de las líneas cobrables.
- **Entrega solo de regalos:** total cero, `payments: []`; no se inserta
  ningún pago ficticio.
- **Otros productos (HHP, TABLETS, LÁMINAS, etc.):** deben tener precio
  mayor a cero. El RPC consulta la categoría en `productos`, sin confiar
  en la categoría que envía el navegador.
- `ultimo_precio_venta` ignora los regalos para no sustituir la
  sugerencia de precio anterior.
- No se cambian ni eliminan ventas, métodos de pago o stock históricos.

**Aplicación:** ejecutar manualmente el SQL 016 en Supabase SQL Editor
después de haber aplicado 015. Es imprescindible para registrar ventas
exclusivamente gratuitas.

## 017 · Samsung Care+ intangible

- Catálogo independiente del snapshot con **64 SKU**, 4 coberturas (TR,
  Robo, Pantalla, Daños), escalas 0–7 y vigencia de 1 o 2 años.
- Los SKU de 1 año empiezan con `SSC+`; los de 2 años, `BA_SSC+`.
- Rangos de precio de etiqueta del **equipo**: 400–1000, 1001–2000,
  2001–3000, 3001–4000, 4001–5000, 5001–6000, 6001–7000,
  7001–10000. El usuario ingresa el precio de etiqueta para elegir escala.
- El **importe de venta SC+** es independiente y editable por el vendedor.
  Se exige precio positivo y cantidad de un plan por línea.
- Se registra como detalle de venta con producto SKU real, precio de etiqueta,
  cobertura, escala, duración e importe para historial y comisiones.
- SC+ no tiene stock, serie de almacén, Kardex ni reposición por reversa.
- El ingreso SC+ se computa solo en su indicador; no debe sumarse a AMT.
- Puede vincularse opcionalmente al equipo físico de la misma venta.
- El catálogo solo se habilita tras ejecutar 017, después de 016.

Comisiones muestra resumen por cobertura, plazo, escala y SKU, así como
montos y unidades SC+ por vendedor activo. La ponderación SC+ permanece
en 10% de acuerdo con el cuadro de referencia.


## 026 · Zonas y responsables

Ejecutar manualmente `026_zonas_encargados.sql` en Supabase SQL Editor **después de 025**. No ejecutar scripts de reset.

- Relaciona el encargado Zonal con `personas.id` aun sin cuenta Supabase Auth; preserva `user_id` de las asignaciones anteriores.
- La vista `/configuraciones/zonas` presenta únicamente Código, Descripción y Encargado.
- Selecciona personal activo de puesto Zonal con autorización Zonal vigente o cuenta activa Zonal.
- Las funciones `owner_save_zone` y `owner_set_zone_active` exigen Owner activo, conservan historial y registran auditoría.
- Desactivar una zona conserva el registro y está bloqueado mientras tenga tiendas activas.
- El campo legado `zonas.nombre` se sincroniza desde `descripcion` para mantener compatibilidad con vistas existentes.

Verificación posterior a la aplicación (solo lectura):

```sql
SELECT version, name FROM public.app_sql_versions WHERE version = 26;
SELECT z.codigo,z.descripcion,p.nombres,p.apellidos
FROM public.zonas z
LEFT JOIN public.zona_zonales zz ON zz.zona_id=z.id AND zz.valid_to IS NULL
LEFT JOIN public.personas p ON p.id=zz.persona_id;
```

No declarar la persistencia probada hasta confirmar en el proyecto Supabase correcto mediante un Owner auténtico.


## 050 · Conteo físico

Conteo independiente por IMEI/serie y SKU, limitado a Stock, Devoluciones y Exhibiciones. Incluye historial y los últimos cinco IMEI. No modifica inventario ni Kardex. En la base donde se aplicó previamente como versión 48, regularizar únicamente su registro a 50; no volver a ejecutar el DDL. En bases nuevas, aplicar `050_conteo_fisico.sql` tras las migraciones anteriores aplicables.
