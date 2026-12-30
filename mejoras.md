# Mejoras y nuevas funcionalidades del Trading Journal

Fecha de revisión: **14 de octubre de 2026**.

Este documento propone un backlog a partir del estado actual del repositorio: frontend Angular 22,
backend NestJS 11/Fastify, Prisma/PostgreSQL, contratos Zod compartidos, migraciones, scripts,
configuración, pruebas y documentación. Incluye los cambios locales presentes en el shell al revisar.
Las propuestas de este documento todavía no están implementadas.

La revisión fue estática, complementada con las pruebas existentes del backend y el chequeo de tipos
compartidos. No se verificó el despliegue en producción, no se consultaron datos privados y no se
leyeron secretos, archivos de usuarios, dependencias instaladas ni código generado como parte de la
revisión funcional. Los problemas descritos tienen evidencia en código; su alcance en producción
debe comprobarse con los escenarios de aceptación indicados.

## 1. Lo que ya existe y conviene aprovechar

| Área               | Capacidades actuales                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Acceso             | Login con contraseña cifrada mediante RSA, cookies HTTP-only, JWT, rotación de refresh tokens y cierre por inactividad.             |
| Registro           | CRUD de trades, cuentas, instrumentos y tipos de trade; filtros, exportación CSV, imágenes y videos.                                |
| Datos de ejecución | Precios de entrada/salida, stop y target planeados, MAE/MFE opcionales y snapshot del valor del punto.                              |
| Importación        | CSV de NinjaTrader, detección de duplicados, resultados por lote y endpoint de historial.                                           |
| Analítica          | Dashboard, calendario, curva de resultados, drawdown, reportes anuales y rendimiento por horario.                                   |
| Capital            | Balance inicial, aportes, retiros y cargos periódicos de data.                                                                      |
| Disciplina         | Notebook diario con estado de ánimo y notas.                                                                                        |
| Mentor Mode        | Digest determinista, segmentos, detección de comportamientos, recomendaciones opcionales con IA, consentimiento, caché e historial. |
| Cuentas fondeadas  | Tracker de evaluaciones/cuentas live, empresas, gastos y ganancias acumuladas.                                                      |
| Interfaz           | Tema claro/oscuro, navegación móvil, diálogos CDK, notificaciones, confirmaciones, estados vacíos y gráficos.                       |
| Base técnica       | Validación Zod, guards, Helmet, rate limiting, request IDs, auditoría de dependencias y 33 pruebas del backend.                     |

Referencias: [rutas](apps/frontend/src/app/app.routes.ts),
[módulos backend](apps/backend/src/app.module.ts),
[modelo de datos](apps/backend/prisma/schema.prisma) y
[contratos compartidos](packages/shared-types/src/index.ts).

Los planes originales describen como pendientes varias capacidades ya implementadas. Playbooks,
Trade Replay y Resource Center sí aparecen deshabilitados en el
[menú actual](apps/frontend/src/app/core/layout/app-shell.component.ts).

## 2. Cómo interpretar la prioridad y el esfuerzo

- **P0:** corregir antes de seguir usando el flujo afectado o habilitarlo a otros usuarios; hay riesgo
  de acceso indebido, pérdida de información o alteración de resultados.
- **P1:** siguiente ciclo de trabajo; afecta confiabilidad, uso diario o recuperación del sistema.
- **P2:** evolución del producto y mejoras de mantenimiento después de estabilizar lo anterior.
- **P3:** explorar cuando exista una necesidad concreta y estén resueltas sus dependencias.

Esfuerzo orientativo: **S** = cambio localizado; **M** = varios componentes o un flujo completo;
**L** = varios módulos, migraciones o infraestructura; **XL** = integración externa o modelo nuevo
con varias etapas. Son tamaños relativos, no compromisos de fechas.

## 3. Correcciones y mejoras sobre lo existente

### M01. Separar administración de usuarios y acceso personal

**P0 · M · Seguridad y aislamiento.**

- **Evidencia:** [UsersController](apps/backend/src/modules/users/users.controller.ts) permite listar,
  crear y actualizar usuarios sin comprobar un rol ni la identidad del actor. El borrado solamente
  impide eliminarse a uno mismo. [UsersService](apps/backend/src/modules/users/users.service.ts)
  recibe el ID objetivo; el modelo `User` no tiene roles. El guard global autentica, pero no resuelve
  estos permisos. El catálogo de instrumentos también es global.
- **Propuesta:** definir administrador y usuario, separar edición del perfil propio de administración
  y restringir las mutaciones de catálogos globales. Revocar sesiones al cambiar una contraseña.
  Adaptar menú y rutas para reflejar los permisos del backend.
- **Aceptación:** un usuario normal no puede listar, modificar contraseñas ni eliminar a otros; las
  llamadas directas a la API también fallan. Un administrador conserva el flujo autorizado.
- **Alcance:** módulos `users`, `auth`, `instruments`, contratos, Prisma y páginas correspondientes.
  Aunque el uso sea personal, conviene resolverlo antes de compartir una segunda cuenta.

### M02. Proteger la lectura de imágenes y videos

**P0 · M · Privacidad de adjuntos.**

- **Evidencia:** [main.ts](apps/backend/src/main.ts) registra `/uploads/` mediante `fastifyStatic`.
  La lectura directa no pasa por los guards de los controladores Nest ni verifica propietario.
  Las comprobaciones de pertenencia al subir o borrar no protegen una URL ya conocida.
- **Propuesta:** servir originales y miniaturas a través de un endpoint autenticado que valide la
  propiedad del trade. Si posteriormente se usa almacenamiento remoto, emplear accesos temporales
  autorizados. Mantener soporte de rangos para reproducción de video.
- **Aceptación:** sin sesión o con otro usuario, una URL válida no entrega el archivo; el dueño
  puede ver imágenes, miniaturas y videos. Verificar también el reverse proxy del despliegue.
- **Alcance:** `main.ts`, módulos `trade-media`, drivers y consumidores de URLs en frontend.

### M03. Hacer confiable la importación de NinjaTrader

**P0 · L · Integridad del historial importado.**

- **Evidencia:** [imports.service.ts](apps/backend/src/modules/imports/imports.service.ts) deduplica
  por `source + externalId`; [nt-csv.parser.ts](apps/backend/src/modules/imports/nt-csv.parser.ts)
  toma ese ID del número de trade. La restricción es global en Prisma, por lo que números repetidos
  entre cuentas o usuarios pueden omitir operaciones válidas. Sin ese número no hay la misma defensa.
- **Otras brechas:** una comisión explícita de cero se sustituye por la predeterminada; en importaciones
  parciales, los errores de parseo no se suman a `skipped`; los alias `profit`, `pnl` y `net` se interpretan como bruto.
  MAE/MFE se copian sin establecer la unidad del archivo, mientras el modelo espera puntos.
  El parser también permite normalizaciones silenciosas de dirección, cantidad y fechas.
- **Propuesta:** definir identidad por usuario, cuenta, origen y una clave estable del broker o una
  huella normalizada; respaldarla con una restricción única y manejo de concurrencia. Validar
  dirección, cantidades enteras, fechas reales y orden temporal. Distinguir ausencia de cero y
  documentar bruto/neto, comisiones, puntos, ticks y dinero por formato de importación.
- **Aceptación:** reimportar el mismo archivo no duplica; dos cuentas con el mismo número de trade
  conservan sus operaciones; cero sigue siendo cero; cada fila queda contabilizada como importada,
  duplicada o inválida; MES/MNQ con varias cantidades cuadran contra archivos de referencia.
- **Alcance:** parser, servicio, contratos `import`/`trade`, migración de unicidad y fixtures CSV.

### M04. Conservar importes y snapshots al editar un trade

**P0 · M · Resultados históricos estables.**

- **Evidencia:** [TradesService.update](apps/backend/src/modules/trades/trades.service.ts) recalcula
  bruto, neto y `pointValueSnapshot` con el valor actual del instrumento, incluso si solo se editan
  notas. El [formulario](apps/frontend/src/app/features/trades/trade-form-dialog.component.ts)
  no reconstruye el modo de override al editar; el contrato de lectura tampoco lo representa.
- **Propuesta:** persistir la procedencia y el modo de cálculo de bruto/neto; conservar snapshots e
  importes cuando no cambian entradas financieras. Definir explícitamente qué cambios recalculan
  y cómo se confirma una sustitución de valores importados o manuales.
- **Aceptación:** editar una nota, emoción o adjunto no modifica P&L; cambiar el catálogo de un
  instrumento no altera operaciones antiguas; los overrides sobreviven a abrir y guardar el formulario.
- **Alcance:** servicio de trades, Prisma, contratos compartidos y formulario de edición.

### M05. Actualizar el script de fusión de usuarios

**P0 antes de ejecutar el script · M · Prevención de pérdida de datos.**

- **Evidencia:** [merge-user.ts](apps/backend/scripts/merge-user.ts) reasigna cuentas, trades,
  sesiones e importaciones, pero omite `CapitalMovement` y `MentorReport`. Ambos dependen del usuario
  mediante borrado en cascada en el [schema](apps/backend/prisma/schema.prisma).
- **Propuesta:** incluir todas las entidades propiedad del usuario en el conteo y traslado; resolver
  conflictos de informes y verificar adjuntos. Mantener revocación de sesiones, simulación y
  transacción. Comprobar movimientos y saldos antes de borrar al usuario origen.
- **Aceptación:** en una base temporal, una fusión conserva aportes, retiros, informes, trades y
  adjuntos; los saldos cuadran y cualquier conflicto revierte el traslado completo.
- **Dependencia:** respaldo restaurable de M21. No ejecutar sobre datos reales para probarlo.

### M06. Evitar cargos duplicados de data

**P1 · M · Consistencia del capital.**

- **Evidencia:** [accounts.service.ts](apps/backend/src/modules/accounts/accounts.service.ts)
  consulta los periodos no cobrados antes de entrar a la transacción de inserción. `DataFeeCharge`
  no tiene una restricción única por cuenta y periodo. Además, consultar cuentas liquida cargos.
- **Propuesta:** acordar la identidad de un cargo, limpiar duplicados existentes si los hubiera y
  protegerla en base de datos. Hacer la liquidación idempotente bajo concurrencia y separar su
  ejecución de las lecturas, mediante una operación explícita o una tarea programada.
- **Aceptación:** dos liquidaciones simultáneas generan un solo cargo por periodo; repetirlas no
  cambia el balance; el comportamiento al modificar frecuencia o importe queda probado.
- **Alcance:** cuentas, `DataFeeCharge`, migración y pruebas con concurrencia real de base de datos.

### M07. Completar paginación y totales del listado de trades

**P1 · M · Visibilidad de todas las operaciones.**

- **Evidencia:** [TradesStore](apps/frontend/src/app/features/trades/trades.store.ts) solicita
  50 registros por página y tiene `setPage`, pero la
  [pantalla](apps/frontend/src/app/features/trades/trades.page.html) no ofrece navegación de páginas.
  Los KPIs y el ordenamiento de [TradesPage](apps/frontend/src/app/features/trades/trades.page.ts)
  se calculan con los registros cargados.
- **Propuesta:** exponer paginación o carga incremental, indicar visibles/total y llevar el
  ordenamiento completo a la API. Obtener agregados del periodo desde backend, separados de la página.
- **Aceptación:** con 120 operaciones se accede a las 120; el mejor trade se encuentra aunque no
  esté en la primera página; los totales corresponden al conjunto filtrado y concuerdan con su exportación.

### M08. Sincronizar cuenta, filtros y resultados entre pantallas

**P1 · M · Estado coherente de la interfaz.**

- **Evidencia:** el [selector](apps/frontend/src/app/core/layout/account-selector.component.ts)
  cambia el estado de cuenta, pero [TradesPage](apps/frontend/src/app/features/trades/trades.page.ts)
  y [DashboardPage](apps/frontend/src/app/features/dashboard/dashboard.page.ts) cargan en momentos
  explícitos sin reaccionar a todos los cambios de selección. Los stores tampoco descartan
  sistemáticamente respuestas de solicitudes anteriores.
- **Propuesta:** definir una clave de consulta con cuenta/periodo/filtros; recargar al cambiarla y
  aceptar únicamente la respuesta vigente. Invalidar balances, dashboard y reportes después de
  crear, editar, importar o borrar trades y movimientos. Mantener el patrón actual de signals y cargar
  los catálogos necesarios al entrar directamente a una pantalla.
- **Cambio de usuario:** [AuthStore](apps/frontend/src/app/core/auth/auth.store.ts) limpia su propio
  estado al salir; el cierre por inactividad navega sin recargar los servicios singleton. Centralizar
  el reset de stores y rechazar respuestas pendientes de la identidad anterior. El alcance visible de
  datos antiguos debe comprobarse en navegador.
- **Aceptación:** cambiar de cuenta actualiza contenido y encabezado juntos; si la respuesta de A
  llega después de B, no reemplaza B. Crear un trade desde el shell actualiza los resúmenes afectados.
  Tras cerrar sesión por inactividad e ingresar como otro usuario, no aparecen datos del anterior.

### M09. Proteger las notas al navegar entre fechas

**P1 · S/M · Conservación del trabajo del usuario.**

- **Evidencia:** [NotebookPage.selectDate](apps/frontend/src/app/features/notebook/notebook.page.ts)
  inicia la carga del nuevo mes y sincroniza el formulario antes de esperar su respuesta. Una nota
  existente puede mostrarse vacía y sobrescribirse al guardar. Tampoco hay protección de borradores.
- **Propuesta:** esperar la carga correspondiente antes de habilitar edición/guardado, ignorar
  respuestas antiguas y conservar cambios pendientes al cambiar fecha o salir.
- **Aceptación:** con red lenta, una entrada de otro mes conserva su contenido; cambiar varias
  fechas rápidamente no mezcla notas; abandonar un borrador permite recuperarlo o descartarlo.

### M10. Recuperar guardados parciales y cuidar el ciclo de vida de archivos

**P1 · M/L · Menos duplicados y archivos huérfanos.**

- **Evidencia:** el [formulario de trade](apps/frontend/src/app/features/trades/trade-form-dialog.component.ts)
  crea el registro antes de subir adjuntos; si falla la subida, reintentar un formulario nuevo puede
  crear otro trade. [TradeMediaService](apps/backend/src/modules/trade-media/trade-media.service.ts)
  escribe archivos antes de terminar miniatura y persistencia. Su controlador carga archivos en memoria.
- **Propuesta:** conservar el ID creado y reintentar únicamente adjuntos fallidos; mostrar progreso
  y estados por archivo. Añadir compensación de escrituras fallidas y limpieza verificable de
  huérfanos. Validar contenido/tamaño antes de persistir y estudiar streaming para videos grandes.
- **Aceptación:** interrumpir una subida y reintentar deja un solo trade; un fallo de miniatura o de
  base de datos no deja archivos permanentes sin referencia. Los límites de UI, backend y proxy coinciden.
- **Dependencia:** coordinar con la autorización de lectura de M02.

### M11. Definir y conciliar las métricas de todas las pantallas

**P1 · L · Resultados interpretables y comparables.**

- **Evidencia:** [InsightsService](apps/backend/src/modules/insights/insights.service.ts) excluye
  cargos de data en `equity`, pero los incluye en KPIs, calendario, anual y drawdown. Su expectancy
  usa operaciones decididas y descuenta fees; [Mentor](apps/backend/src/modules/mentor/digest.stats.ts)
  usa neto de todos los trades dividido por su cantidad, antes de fees. Mejor/peor día en Insights
  parten de cero, lo que produce un extremo ficticio en periodos totalmente positivos o negativos.
- **Propuesta:** documentar un contrato de métricas: bruto, comisión, neto de trades, costos de data,
  resultado final, balance y flujos de capital. Unificar fórmulas equivalentes y nombrar por separado
  métricas con bases distintas. Compartir funciones puras cuando la semántica sea la misma.
- **Presentación:** [trades.page.html](apps/frontend/src/app/features/trades/trades.page.html) usa
  `formatUsdAbs` para expectancy, ocultando su signo. Conservar el signo de resultados negativos y
  obtener la fecha real de última importación: actualmente la página siempre dice «unos minutos».
- **Drawdown:** hoy el porcentaje se calcula sobre el pico del resultado acumulado desde cero y los
  días cuentan observaciones. Definir si se necesita caída de saldo, de P&L, días calendario o jornadas
  operadas; etiquetar y calcular cada opción sin divisiones engañosas cuando el pico es cero.
- **Aceptación:** fixtures con comisiones, break-even, solo pérdidas, solo ganancias y días con fees
  sin trades producen cifras conciliables. Los aportes/retiros cambian saldo, no ganancia de trading.

### M12. Aprovechar los datos de ejecución dentro de Mentor Mode

> **Estado (2026-12-30): hecho en parte.** Mentor calcula cobertura, R, riesgo, stops
> excedidos y aprovechamiento de MAE/MFE. Pendiente: estado de revisión independiente de `source` y
> revisar el umbral de break-even por instrumento.

**P1 · M/L · Recomendaciones basadas en información disponible.**

- **Evidencia:** [trade.ts](packages/shared-types/src/trade.ts) y Prisma ya contienen `entryPrice`,
  `exitPrice`, `plannedStop`, `plannedTarget`, `mae` y `mfe`. Sin embargo,
  [mentorDataGaps](packages/shared-types/src/mentor.ts) y el
  [prompt](apps/backend/src/modules/mentor/mentor.prompt.ts) todavía los describen como ausentes.
- **Propuesta:** incorporarlos al digest y calcular cobertura por métrica, riesgo inicial,
  resultado en R y aprovechamiento de excursiones cuando los datos y unidades lo permitan.
  Distinguir dato faltante, importado, inferido y confirmado por el usuario. Revisar también el
  umbral global de break-even por puntos antes de aplicarlo a instrumentos diferentes.
- **Revisión cualitativa:** añadir estado de revisión independiente de `source`; actualmente
  [digest.dimensions.ts](apps/backend/src/modules/mentor/digest.dimensions.ts) mantiene importados
  como `UNREVIEWED` aunque después se editen sus etiquetas. Conservar el origen y registrar qué
  campos fueron confirmados, en lugar de convertir artificialmente el trade a manual.
- **Aceptación:** un periodo sin stops comunica que no puede calcular R; un periodo con cobertura
  parcial muestra su denominador; nunca transforma valores ausentes en cero. Los trades importados
  revisados pueden aportar etiquetas confirmadas sin inventar emociones.
- **Dependencias:** M03, M04 y definición de métricas de M11; versionar digest y caché al cambiarlo.

### M13. Recuperar informes pendientes y separar consumo de historial

> **Estado (2026-12-30): hecho en parte.** Un `PENDING` abandonado se libera al
> generar y un `NO_ADVICE` se regenera al configurar la IA. Pendiente: registrar intentos y consumo
> aparte del historial y manejar conflictos transaccionales.

**P1 · M/L · Operación confiable de Mentor.**

- **Evidencia:** [MentorService](apps/backend/src/modules/mentor/mentor.service.ts) ya reserva con
  transacción serializable y clave única, pero un `PENDING` no expira si el proceso se interrumpe.
  La cuota se cuenta desde informes que el usuario puede borrar. Al fallar la generación se elimina
  la reserva, incluso si ya hubo consumo externo.
- **Propuesta:** dar vencimiento y recuperación a los trabajos; manejar conflictos transaccionales;
  guardar intentos, estado y consumo en un registro independiente del historial visible. Preservar
  la idempotencia existente y definir cuándo se reintenta un informe sin consejo.
- **Aceptación:** reiniciar durante una generación no bloquea ese periodo indefinidamente; dos
  solicitudes iguales comparten trabajo; borrar un informe no repone cuota ni borra gasto registrado.

### M14. Validar evidencia, contexto y errores del Mentor

> **Estado (2026-12-30): hecho en parte.** El servidor exige candidatos del digest, descarta
> fugas con muestra insuficiente y ya no registra cuerpos crudos del proveedor. Pendiente: el tamaño
> final cuando el Notebook excede el presupuesto y el consentimiento por usuario.

**P1 · M · Calidad verificable del análisis.**

- **Evidencia:** [normalizeAdvice](apps/backend/src/modules/mentor/mentor.advice.ts) verifica que
  los segmentos existan, pero eso no garantiza que una recomendación de eliminar pertenezca a los
  candidatos deterministas o tenga evidencia suficiente. En
  [digest.notes.ts](apps/backend/src/modules/mentor/digest.notes.ts), recortar notas de trades no
  garantiza el límite final si las sesiones del Notebook ya lo superan.
- **Propuesta:** exigir referencias válidas y suficientes, aplicar las restricciones de confianza
  también en servidor y comprobar el tamaño final de todo el digest. Recortar por prioridad con
  marcas explícitas de lo omitido. Sanitizar errores del proveedor en
  [openai.client.ts](apps/backend/src/modules/mentor/openai.client.ts), evitando registrar cuerpos crudos.
- **Consentimiento:** [MentorStore](apps/frontend/src/app/features/mentor/mentor.store.ts) lo persiste
  bajo una clave global del navegador. Vincularlo a usuario y versión de la información compartida,
  y permitir revocarlo, para que otra identidad no herede esa decisión.
- **Aceptación:** un consejo sin evidencia o sobre un segmento no elegible se rechaza o degrada;
  un Notebook muy largo respeta el presupuesto; los logs contienen código/request ID y no notas;
  cambiar de usuario no reutiliza consentimiento ajeno.

### M15. Hacer explícitas zona horaria y moneda

**P1 para coherencia; P2 para ampliar soporte · L.**

- **Evidencia:** el usuario tiene `timezone` y las cuentas tienen `currency`, pero
  [format.ts](apps/frontend/src/app/shared/format.ts) presenta fechas en UTC y dinero en USD.
  La convención actual guarda horarios de trading como hora de pared UTC. Insights agrega cuentas
  sin la comprobación de monedas mezcladas que sí tiene Mentor.
- **Propuesta:** mientras el producto sea USD, validar ese alcance o bloquear agregados mixtos.
  Para ampliarlo, definir moneda de reporte y conversión fechada. En fechas, distinguir instante,
  fecha de sesión y zona del origen; acordar una migración que preserve el significado histórico.
- **Aceptación:** nunca se suman USD y EUR como si fueran lo mismo; un trade cerca de medianoche
  pertenece al mismo día en importación, listado, calendario y Mentor. Los casos de horario de verano
  quedan cubiertos antes de habilitar zonas configurables.
- **Restricción:** no cambiar solamente el formateo del navegador: desplazaría fechas históricas sin
  corregir su interpretación en importación y backend.

### M16. Hacer atómica la rotación de sesiones

**P1 · M · Autenticación consistente bajo concurrencia.**

- **Evidencia:** [AuthService.refresh](apps/backend/src/modules/auth/auth.service.ts) consulta el
  token, emite otro y revoca el anterior en pasos separados. El
  [interceptor](apps/frontend/src/app/core/http/auth-refresh.interceptor.ts) comparte el refresh
  dentro de una pestaña, pero no coordina todas las pestañas ni todos los clientes.
- **Propuesta:** consumir el refresh mediante una operación condicional/transaccional y definir
  la política para concurrencia legítima. Invalidar sesiones al cambiar credenciales, limpiar tokens
  vencidos y exigir configuración coherente de secretos y tiempos de expiración.
- **Aceptación:** dos refresh simultáneos no crean dos ramas activas; la política entre pestañas
  está probada; cambiar contraseña invalida las sesiones según el contrato definido.

### M17. Alinear las métricas del Tracker con lo que representan

**P1 · M · Seguimiento real de cuentas fondeadas.**

- **Evidencia:** [TrackerPage](apps/frontend/src/app/features/tracker/tracker.page.ts) calcula
  `withdrawalsCount` contando cuentas live con ganancias, aunque la interfaz lo presenta como número
  de retiros. Su gráfica usa pérdidas de trades como gastos y P&L acumulado como capital, mezclando
  ese universo con los gastos/ganancias del tracker.
- **Propuesta:** corregir nombres y fuentes; distinguir rentabilidad operativa, pagos recibidos,
  costo de evaluaciones y capital de cuenta. Añadir movimientos fechados si se quiere contar retiros
  reales y filtrar costos por periodo. Definir si ROI representa beneficio neto/costo o ingresos/costo.
- **Aceptación:** dos retiros de una misma cuenta cuentan como dos; un periodo sin trades puede
  mostrar gastos de evaluación; cada tarjeta y gráfica explica su fuente y responde a sus filtros.

### M18. Reforzar contratos de entrada y exportación

**P1 · M · Datos inválidos detectados antes de persistir.**

- **Evidencia:** existen contratos Zod en [shared-types](packages/shared-types/src/index.ts), pero
  varias cantidades monetarias son strings sin toda la validación semántica necesaria. El CSV usa
  un [escape sintáctico](apps/backend/src/modules/trades/trades.csv.ts) que no neutraliza fórmulas
  introducidas en campos de texto editables.
- **Propuesta:** validar decimales finitos, escala, límites de negocio y relaciones de fechas/precios;
  conservar `Decimal` en cálculos monetarios. Unificar errores por campo. En CSV, tratar como texto
  las celdas libres que una hoja de cálculo podría ejecutar como fórmula, conservando números legítimos.
- **Aceptación:** importes malformados generan 400 comprensible; operaciones no dejan cambios
  parciales; texto que comienza con caracteres de fórmula se exporta de forma segura y legible.

### M19. Convertir pruebas y CI en una barrera real de regresiones

**P1 · L, incremental · Confianza para implementar el backlog.**

- **Evidencia:** hay tres archivos de pruebas backend, concentrados en Mentor; no hay specs frontend.
  El único [workflow](.github/workflows/security-audit.yml) ejecuta auditoría de dependencias.
  No se debe confundir esta auditoría con una validación de build, contratos o flujos de usuario.
- **Propuesta:** ampliar pruebas con cada corrección: permisos entre dos usuarios, importación,
  edición sin cambiar P&L, cargos concurrentes, refresh y métricas. Agregar pruebas de UI para cuenta,
  paginación, Notebook y adjuntos, y recorridos de integración con base temporal.
- **CI mínimo:** instalación con lockfile, formato del alcance acordado, lint real, typecheck,
  pruebas sin modo watch y build. Añadir un script de test raíz; conservar la auditoría existente.
- **Aceptación:** un cambio que rompe cualquiera de los escenarios anteriores falla en un PR;
  la ejecución no utiliza la base personal ni servicios externos facturables.

### M20. Ordenar tooling, desarrollo local y documentación

**P1 · M · Comandos que correspondan al estado real.**

- **Evidencia:** [package.json](package.json) no tiene script raíz de test; el lint backend invoca
  ESLint sin configuración/dependencia propia y el frontend usa un fallback a TypeScript.
  El formato raíz excluye SCSS del glob. [README.md](README.md) aún dice Angular 21 y Fase 1;
  [journal.md](journal.md) mezcla planes y auditorías históricas. El paquete compartido se consume
  desde `dist`, por lo que requiere recompilación al cambiar contratos durante desarrollo.
- **Propuesta:** separar `lint`, `typecheck`, `test` y `build`; establecer reglas reales de
  TypeScript/Angular y estilos; incluir SCSS en formato. Resolver la configuración de Prettier base
  frente a las configuraciones efectivas, automatizar el watch de contratos y documentar un arranque
  completo con base, variables, migraciones, generación Prisma y primer usuario.
- **Aceptación:** una clonación limpia puede seguir instrucciones vigentes; cambiar un contrato
  se refleja en ambas apps; cada comando informa honestamente qué verifica. Elegir una versión de
  Node consistente con CI y comprobar el gestor de paquetes efectivo y sus overrides.
- **Alcance:** manifests, `turbo.json`, `packages/config`, README y planes. Aplicar reglas nuevas
  gradualmente, con cambios de formato masivo separados de los cambios funcionales.

### M21. Versionar despliegue y probar restauración de respaldos

**P1 · M/L · Recuperación ante fallos.**

- **Evidencia:** [PLAN-DESPLIEGUE.md](PLAN-DESPLIEGUE.md) contiene una topología Windows/nginx/túnel
  y pasos manuales. Los archivos propuestos `deploy/nginx-journal.conf`, `DEPLOY.md` y la plantilla
  de producción no están en el árbol revisado. No hay automatización versionada de backup periódico.
  Esto no demuestra que no existan respaldos externos: hay que comprobar la operación real.
- **Propuesta:** documentar el despliegue efectivo, migraciones y reversión de aplicación; mantener
  configuración sin secretos. Respaldar PostgreSQL y adjuntos con retención y copia fuera del equipo,
  definir pérdida de datos tolerable y tiempo objetivo de recuperación, y ensayar restauraciones.
- **Aceptación:** restaurar en otra base/directorio reproduce cuentas, saldos, trades y archivos;
  se verifica integridad y acceso. El procedimiento de actualización contempla migraciones que no
  pueden deshacerse simplemente restaurando el binario anterior.
- **Restricción:** conservar Windows nativo y el mismo origen SPA/API; no se necesita migrar a Docker
  ni cambiar de hosting para realizar esta mejora.

### M22. Mejorar salud del servicio y diagnóstico

**P1 · M · Fallos detectables y reinicios controlados.**

- **Evidencia:** [health.controller.ts](apps/backend/src/modules/health/health.controller.ts)
  responde HTTP 200 incluso cuando indica base caída. [main.ts](apps/backend/src/main.ts) no habilita
  shutdown hooks, escucha en `0.0.0.0` y no configura confianza selectiva en el proxy. Ya hay request IDs
  y filtro de errores; la mejora consiste en completar su uso.
- **Propuesta:** separar proceso vivo de disponibilidad, responder estado HTTP adecuado al fallar
  dependencias y comprobar storage. Configurar bind y proxies confiables para la topología real;
  drenar conexiones al apagar y añadir logs estructurados con contexto y redacción de datos sensibles.
- **Aceptación:** la monitorización detecta base o disco no disponibles; reiniciar no interrumpe
  escrituras confirmadas; los límites de solicitudes distinguen clientes sin confiar en cabeceras
  arbitrarias; un error puede seguirse por request ID sin revelar datos privados.

### M23. Medir y optimizar consultas que crecen con el historial

**P2 · M/L · Escalabilidad basada en medición.**

- **Evidencia:** [InsightsService](apps/backend/src/modules/insights/insights.service.ts) carga
  operaciones para agregar en memoria; distintas tarjetas solicitan conjuntos relacionados.
  La importación hace consultas/escrituras por fila. Son oportunidades de medición, no una afirmación
  de lentitud observada: no se ejecutaron benchmarks sobre datos reales.
- **Propuesta:** medir latencia, memoria, cantidad de consultas y planes SQL con historiales sintéticos.
  Evaluar agregación en base de datos, índices por usuario/cuenta/fecha, lotes en importación y
  respuestas de resumen compartidas. Añadir caché solo con invalidación definida por M08.
- **Aceptación:** registrar una línea base y una meta acordada; demostrar mejora con resultados
  idénticos y aislamiento entre usuarios. Evitar introducir Redis, colas o particionado sin necesidad.

### M24. Completar accesibilidad y consistencia visual

**P2 · M · Uso cómodo por teclado y en móvil.**

- **Evidencia:** ya existen CDK, labels, soporte móvil y tokens de tema. Aun así, el
  [Tracker](apps/frontend/src/app/features/tracker/tracker.page.ts) dibuja una gráfica canvas propia
  con colores fijos, fuera del [wrapper compartido](apps/frontend/src/app/shared/ui/chart.component.ts).
  Los componentes y plantillas conservan estilos inline y convenciones desiguales.
- **Propuesta:** auditar semántica de tablas, nombres accesibles, foco, contraste y errores de
  formularios; ofrecer alternativa textual a gráficos; reutilizar tokens y wrapper cuando encaje.
  Incorporar `data-test` estables con un catálogo de nombres y externalizar estilos al tocar cada flujo.
  Corregir indicaciones que no corresponden al comportamiento: el shell muestra `⌘ N`, pero no
  implementa ese atajo; implementarlo según plataforma o retirar la indicación.
- **Aceptación:** login, trade, importación y Notebook se completan con teclado; diálogos devuelven
  el foco; las pantallas funcionan a 360 px y con zoom al 200 %; los gráficos se entienden sin depender
  solamente del color. Verificar en ambos temas sin rehacer toda la interfaz.

## 4. Nuevas funcionalidades con una primera versión concreta

### F01. Playbooks con reglas y ejemplos

**P2 · L · Dependencias: M04, M11 y M12.**

Evolucionar los tipos de trade hacia setups con contexto válido, reglas de entrada/salida, invalidación,
checklist y ejemplos de ejecuciones correctas/incorrectas. Relacionar cada trade con la versión del
playbook utilizada para conservar historia.

**Primera versión:** catálogo, checklist por operación y resultados por setup/cumplimiento.
**Éxito verificable:** filtrar operaciones de un playbook y comparar las que cumplieron sus reglas.
Base: [trade-types](apps/backend/src/modules/trade-types/trade-types.service.ts) y
[Trade](packages/shared-types/src/trade.ts).

### F02. Panel de riesgo y disciplina de sesión

**P2 · L · Dependencias: M11, M12 y M15.**

Configurar límites personales por cuenta: pérdida diaria, cantidad de operaciones, riesgo planeado,
pausa tras una secuencia y desviaciones de tamaño. Calcular tamaño sugerido a partir de stop,
instrumento y presupuesto de riesgo, con supuestos visibles.

**Primera versión:** checklist previo, presupuesto consumido y alertas dentro del journal.
**Éxito verificable:** una sesión de prueba activa cada alerta en el límite definido. El alcance inicial
es informativo; bloquear órdenes reales requiere integración con la plataforma de ejecución.
Base: [cuentas](packages/shared-types/src/account.ts), [trades](packages/shared-types/src/trade.ts)
y [sesiones](packages/shared-types/src/session.ts).

### F03. Reglas de fondeo y registro de payouts

**P2 · L · Dependencias: M17 y M11.**

Registrar pagos, resets, activaciones, suscripciones y cambios de estado como eventos fechados.
Permitir reglas configurables por cuenta: objetivo, pérdida máxima, trailing drawdown, jornadas
mínimas y consistencia, sin asumir que todas las firmas aplican las mismas condiciones.

**Primera versión:** historial de pagos/gastos y progreso de evaluación con reglas introducidas por
el usuario. **Éxito verificable:** dos payouts y un reset se reflejan en el periodo correcto; un cambio
de reglas no reescribe el historial. Base: [TrackerAccount](packages/shared-types/src/tracker-account.ts).

### F04. Seguimiento de compromisos del Mentor

> **Estado (2026-12-30): primera versión automática.** El informe compara cada regla del anterior con
> el periodo y muestra su cumplimiento. Pendiente: aceptar una recomendación, definir una meta y
> enlazar los trades que la sustentan.

**P2 · M · Dependencias: M12–M14.**

Convertir una recomendación en una acción revisable: responsable, periodo, condición observable y
estado. Mostrar cumplimiento y resultados posteriores con enlaces a los trades que lo sustentan.

**Primera versión:** aceptar una recomendación, definir una meta y revisarla la semana siguiente.
**Éxito verificable:** cada conclusión indica tamaño de muestra, periodo y evidencia, y distingue evolución
observada de causalidad. Base: [MentorReport](packages/shared-types/src/mentor.ts) y su historial.

### F05. Asistente de importación con vista previa y conciliación

**P2 · L · Dependencias: M03 y M04.**

Agregar selección de formato, zona horaria y unidades, mapeo de columnas, vista previa de operaciones,
duplicados y errores, más resumen de bruto/comisiones/neto antes de confirmar. Reutilizar el endpoint
de historial existente y relacionar cada trade con su lote de origen.

**Primera versión:** preview de NinjaTrader, confirmación y detalle de lote.
**Éxito verificable:** el conteo y los importes confirmados coinciden con lo persistido; corregir un
archivo y repetirlo no duplica. Después, permitir revertir un lote con reglas para trades ya editados
y añadir otros formatos solo a partir de archivos de referencia.

### F06. Vistas guardadas, búsqueda y edición por lotes

**P2 · M/L · Dependencias: M07, M08 y M18.**

Guardar combinaciones de cuenta, fechas, instrumento, setup y resultado; compartirlas entre listado,
reportes y Mentor mediante una selección explícita. Añadir búsqueda en notas y filtros por duración,
PnL, existencia de captura y revisión pendiente.

**Primera versión:** vistas guardadas y asignación masiva de tipo/etiqueta/revisión.
**Éxito verificable:** reabrir una vista reproduce sus filtros y totales; una acción masiva muestra
cuántos registros afecta y reporta fallos por registro. Base: `TradesStore` y contratos de filtros.

### F07. Rutina de preparación y revisión del Notebook

**P2 · M · Dependencia: M09.**

Añadir plantillas de premercado/cierre, objetivos de proceso, checklist, lecciones y vínculos con trades.
Un editor Markdown con vista previa segura y búsqueda haría más útil el texto que ya se almacena.

**Primera versión:** plantilla diaria, borradores y revisión semanal con operaciones enlazadas.
**Éxito verificable:** completar la rutina no exige duplicar datos del listado; las notas conservan
borradores y enlaces al cambiar fechas. La futura biblioteca de recursos puede reutilizar lecciones
y ejemplos de playbooks, sin crear un módulo vacío independiente.

### F08. Revisión visual de operaciones y replay por etapas

**P2 para revisión; P3 para replay de mercado · M/XL.**

Aprovechar capturas/videos existentes para una secuencia de revisión con anotaciones, momento de
entrada, salida, stop/target y comentarios. Conservar siempre los archivos originales.

**Primera versión:** comparar antes/después y navegar trades con notas sobre sus capturas.
**Éxito verificable:** las anotaciones sobreviven a recargar y permanecen ligadas al archivo correcto.
El replay real de velas necesita datos OHLC/ticks, fuente, permisos de uso, almacenamiento y
sincronización temporal; no puede reconstruirse únicamente con precios de entrada/salida y MAE/MFE.
Base: [visor existente](apps/frontend/src/app/shared/image-viewer.component.ts) y `trade-media`.

### F09. Sincronización desde NinjaTrader

**P3 · XL · Dependencias: M03, M04, M15, M16 y M19.**

Crear un Add-On/NinjaScript con ingestión autenticada por dispositivo, reintentos y deduplicación de
ejecuciones. Definir cómo consolidar fills, entradas parciales, salidas parciales y reconexiones.

**Primera versión:** importar automáticamente operaciones cerradas en una cuenta de prueba,
manteniendo el CSV como conciliación. **Éxito verificable:** reiniciar o reenviar eventos no duplica ni
pierde ejecuciones. Actualización en vivo por SSE/WebSocket puede agregarse después de validar ingestión.

### F10. Revisión semanal y exportación completa del journal

**P2 · M/L · Dependencias: M11 y M15.**

Comparar periodos equivalentes y generar una revisión con métricas, setups, capturas, lecciones y
acciones pendientes. Ofrecer exportación portable de cuentas, movimientos, operaciones y notas;
el CSV de trades existente cubre solo una parte de la información.

**Primera versión:** informe imprimible/PDF y exportación estructurada del usuario autenticado.
**Éxito verificable:** el informe coincide con el periodo seleccionado; la exportación documenta
versión, moneda y fechas. Un archivo portable para el usuario y un backup restaurable del servidor
deben tener contratos distintos.

### F11. PWA y borradores sin conexión

**P3 · L · Dependencias: M08–M10 y M16.**

Permitir instalar la aplicación y preparar notas o trades sin conexión. Comenzar con borradores
locales identificados como pendientes, y avanzar después hacia sincronización con resolución de conflictos.

**Primera versión:** Notebook y formulario manual recuperables tras cerrar la pestaña.
**Éxito verificable:** reconectar sincroniza una sola vez, informa conflictos y separa datos por usuario;
cerrar sesión elimina o protege el contenido local según la política elegida. Evitar cachear
indiscriminadamente respuestas privadas y archivos grandes.

### F12. Perfil, inicio guiado y gestión de sesiones

**P2 · M/L · Dependencias: M01, M15 y M16.**

Guiar la creación de primera cuenta, instrumentos, tipos de trade y primera importación; separar
preferencias personales de la pantalla administrativa de usuarios. Mostrar sesiones/dispositivos,
permitir revocarlos y evaluar autenticación de segundo factor si se amplía el acceso.

**Primera versión:** checklist inicial, perfil propio y cierre de otras sesiones.
**Éxito verificable:** un usuario nuevo registra su primera operación sin entrar a administración;
las preferencias guardadas se aplican de forma consistente y la revocación tiene efecto comprobable.

## 5. Secuencia de implementación sugerida

| Etapa                        | Trabajo                                                               | Condición para avanzar                                                                                                                   |
| ---------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Datos y permisos          | M01–M06, respaldo inicial de M21 y pruebas enfocadas de M19.          | Aislamiento entre usuarios, importaciones idempotentes, P&L estable y ausencia de duplicados de cargos; fusión probada en base temporal. |
| 2. Uso diario                | M07–M10 y M17.                                                        | Cambios de cuenta correctos, historial completo, notas conservadas y reintentos sin duplicación.                                         |
| 3. Analítica confiable       | M11–M16 y M18.                                                        | Contratos de métricas definidos, Mentor con evidencia/cobertura y recuperación, fechas/monedas explícitas.                               |
| 4. Operación y mantenimiento | Completar M19–M24.                                                    | CI útil, restauración ensayada, despliegue documentado y mediciones de rendimiento/accesibilidad.                                        |
| 5. Producto                  | F01, F02, F04 y F07 como primer grupo; F03/F05/F06/F10/F12 según uso. | Reglas, revisiones e inicio guiado aportan utilidad observable sobre datos confiables.                                                   |
| 6. Integraciones             | F08, F09 y F11 según demanda y dependencias.                          | Cada integración tiene un caso de uso, contrato de datos y prueba de recuperación.                                                       |

Las etapas no obligan a terminar todo el backlog. Las pruebas, backups y documentación acompañan cada
cambio. Para el primer incremento propondría **permisos, importación, preservación del P&L y
paginación/cambio de cuenta**, con pruebas de regresión para esos cuatro flujos.

Decisiones de producto que deben resolverse al tomar cada iniciativa: uso exclusivamente personal o
multiusuario; USD exclusivo o varias monedas; significado histórico de los horarios; reglas de
break-even/drawdown; y si el tracker mide cuentas, pagos recibidos o ambos.

## 6. Validación de esta revisión

- `pnpm.cmd exec prettier --write mejoras.md` y `pnpm.cmd exec prettier --check mejoras.md`:
  documento formateado y chequeo aprobado. La comprobación inicial detectó formato pendiente, corregido
  con el primer comando.
- Verificación local mediante Node: **61 enlaces resuelven a rutas existentes**, 24 mejoras y
  12 funcionalidades tienen identificadores únicos.
- `pnpm.cmd --filter @journal/backend exec vitest run`: **3 archivos y 33 pruebas pasaron**. Los logs
  de error de `OpenAiClient` pertenecen a casos de fallo ejercitados por la suite.
- `pnpm.cmd --filter @journal/shared-types lint`: **pasó**; ejecuta `tsc -p tsconfig.json --noEmit`.
- El entorno reportó Node `v25.2.1`; los resultados no certifican ejecución bajo Node 22, utilizado
  en el workflow revisado. La invocación directa `pnpm --version` fue bloqueada por la política de
  PowerShell; se utilizó `pnpm.cmd` sin cambiar esa política.
- El intento `pnpm.cmd --filter @journal/backend test --run` fue rechazado con `Unknown option: run`;
  se reemplazó por el comando explícito de Vitest mostrado arriba.
- El lanzador emitió una advertencia sobre `pnpm.overrides`; debe comprobarse su aplicación efectiva
  al ordenar el tooling. No se modificaron versiones ni dependencias durante esta revisión.
- Lint de aplicación, build completo, frontend/E2E, restauración y pruebas contra PostgreSQL:
  **no ejecutados**. El único artefacto solicitado es este documento; no se presenta esta revisión
  como una certificación funcional o de seguridad del sistema desplegado.

Checklist documental: alcance y supuestos explícitos; propuestas contrastadas con código; prioridades,
dependencias y criterios de aceptación revisados; enlaces comprobados; cambios previos del usuario
conservados. No se modificaron unidades de código, por lo que las reglas sobre comparaciones,
constantes, tipos, complejidad, JSDoc, selectores, estilos y logs no generan cambios en esta entrega.

Al implementar cada punto, su criterio de aceptación debe convertirse en una prueba automatizada o
una verificación reproducible. Las oportunidades nuevas son propuestas de producto, no defectos
confirmados ni compromisos de implementación.
