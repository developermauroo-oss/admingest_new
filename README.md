# AdminGes

Sistema de gestión comercial con ventas, inventario, cuotas, comisiones y horarios.

## Instalación V1

1. En un proyecto Supabase nuevo, abre SQL Editor y ejecuta [el esquema completo de AdminGes](sql/ADMINGES_V1_SCHEMA.sql).
2. En **Authentication → Users**, crea la cuenta inicial con correo confirmado. Ejecuta [el SQL del primer Owner](sql/BOOTSTRAP_FIRST_OWNER.sql) tras completar el correo, los nombres y los apellidos. En AdminGes, entra con esa cuenta y crea primero un integrante con puesto y autorización Zonal, luego la zona y la tienda.
3. Para desarrollo local, copia `.env.example` a `.env.local`, completa las variables y ejecuta `npm ci` y `npm run dev`. Para Vercel, importa el repositorio con `main` como rama de producción y configura esas mismas variables en **Production**. Usa el origen HTTPS de la aplicación para `NEXT_PUBLIC_APP_URL`. Guarda la clave de servidor y la de cifrado como variables privadas. Para generar la clave de cifrado del registro, ejecuta `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` fuera de Git.
4. Verifica el acceso del Owner y la primera carga de inventario en el entorno desplegado. Si Vercel devuelve 413 al cargar el Excel, consulta el [límite de tamaño de Vercel Functions](https://vercel.com/docs/errors/function_payload_too_large).

## Módulos

- **Inventario**
  - Cargar
  - Stock
  - Análisis
- **Ventas**
  - Agregar
  - Historial
  - Análisis
- **Cuotas**
  - Cuotas Diaria
  - Cuota Mensual
  - Seguimiento Mensual
  - Seguimiento Diario
- **Personal**
  - Vista única para listar y agregar personal
- **Herramientas**
  - Specs
  - Gancheras
  - Preciador

La cuenta Owner administra zonas, tiendas, personal y permisos. El módulo Asistencia conserva la gestión de horarios.

## Stack

- Next.js 16 + TypeScript
- Tailwind CSS
- Supabase Auth + PostgreSQL + RLS
- React Hook Form + Zod
- SweetAlert2
- Font Awesome

## Inventario

El Excel diario es el canon del inventario. Cada carga genera un snapshot candidato, se valida contra el snapshot vigente y solo después de confirmación pasa a ser el estado actual.

- `inventory_snapshots`: historial de snapshots.
- `inventory_snapshot_items`: detalle normalizado por SKU, serie y ubicación.
- `inventory_serial_registry`: registro histórico de IMEI/series.
- `inventario_kardex`: entradas, salidas y traslados.
- `inventario_stock`: vista del último snapshot aplicado.

## SQL versionado

Las bases existentes se actualizan con los SQL numerados pendientes. El archivo histórico `001_reset_nucleo.sql` elimina datos y usuarios Auth. Para inicializar un proyecto nuevo usa el esquema V1 del inicio de este documento.


## Rutas

La aplicación usa rutas semánticas por módulo. Ejemplos:

```text
/inventario/stock
/inventario/movimientos
/inventario/cargar
/ventas/dias
/cuotas/seguimiento-diario
/personal
/herramientas/specs
```

`/dashboard` se conserva únicamente como redirect de compatibilidad para enlaces antiguos.


## Estructura del código

AdminGes usa organización por features:

```text
src/app/       rutas, layouts y route handlers
src/features/  lógica y UI por módulo
src/components/shell/  shell compartido
src/components/ui/     primitivas reutilizables
src/config/    configuración estática
src/lib/supabase/ integración Supabase
```

Las páginas de App Router son delgadas y delegan el trabajo a su feature. La API de inventario vive bajo `/api/inventario/*`.


### Ventas

```text
/ventas/dia        Día de venta actual
/ventas/dias       Histórico de días
/ventas/dias/:id   Vista de un día específico
/ventas/analisis   Análisis
```

Una jornada abierta anterior se muestra en Día de venta y puede cerrarse desde
la propia interfaz. Los días cerrados permanecen consultables en modo solo
lectura.
