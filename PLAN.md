# Plan de Implementación — `llm-eval` Agent Harness

Este plan traduce los 4 documentos fundacionales del repositorio ([README.md](README.md), [WHAT.md](WHAT.md), [HOW.md](HOW.md) e [INVENTORY.md](INVENTORY.md)) en una hoja de ruta ejecutable por fases.

---

## 1. Decisiones Arquitectónicas Base

Antes de escribir código, el diseño queda fijado sobre 4 decisiones:

1. **Enfoque incremental (Lean-first):** Implementar primero el núcleo operativo mínimo descrito en `HOW.md` + `INVENTORY.md` cumpliendo estrictamente el contrato de invisibilidad y fuentes de verdad de `WHAT.md`. Diferir piezas avanzadas (`profiles/GENERATING.md`, `docs/traceability.md`, catálogo de lint rules reutilizables) a la Fase 5.
2. **Runtime y stack:** **Bun + TypeScript** (ejecución directa de scripts `.ts` sin paso de build, `bun test` para pruebas unitarias e integración, Biome + `tsc --noEmit` como guardrails determinísticos del propio repositorio).
3. **Project home local en `.harness/` (sin binding home externo):** Todo el estado por proyecto vive directamente dentro de `<target-repo>/.harness/`. Para preservar la garantía de `WHAT.md` (*"refresh resetea cualquier drift byte a byte sin tocar nada fuera de `MANIFEST.json`"*), `MANIFEST.json` clasificará cada entrada en dos tipos:
   - `managed`: archivos generados desde las plantillas de `llm-eval` + `.harness/config.json` (ej. `AGENTS.md`, `RTK.md`, `CLAUDE.local.md`, `.harness/docs/*`, `.harness/skills/*`). Un `refresh` los regenera byte a byte y detecta drift por SHA-256.
   - `owned`: archivos curados del proyecto (ej. `.harness/config.json`, `.harness/features/*`, `.harness/graphify/*`, `.harness/evidence/*`). Nunca se sobrescriben ni destruyen en un `refresh`.
4. **Reconciliación explícita con `WHAT.md`:** En la Fase 0 se actualizará `WHAT.md` para alinear el modelo local-first (`.harness/` como project home) y las rutas definitivas del CLI (`src/install.ts` o binario `harness`), eliminando referencias huérfanas al repo Taos que no apliquen.

---

## 2. Estructura Objetivo

### 2.1 Tool Layer (`llm-eval` — este repositorio)

```text
llm-eval/
├── README.md
├── WHAT.md
├── HOW.md
├── INVENTORY.md
├── PLAN.md
├── package.json
├── tsconfig.json
├── biome.json
├── docs/                           # Contratos genéricos compartidos
│   ├── operating-model.md          # Resumen operativo embebible/referenciable
│   ├── feature-map-spec.md         # Esquema y reglas del Feature Map
│   └── evidence-spec.md            # Estándar de pruebas visuales/ejecución
├── templates/                      # Plantillas renderizadas en repos destino
│   ├── AGENTS.template.md          # Entry point que embebe RTK.md + glosario + rutas
│   ├── RTK.md                      # Disciplina de shell compartida
│   ├── config.template.json        # Esquema inicial de .harness/config.json
│   └── feature.template.md         # Plantilla de entrada en .harness/features/
├── skills/                         # Las 4 skills enfocadas del flujo SDLC
│   ├── harness-onboard/SKILL.md    # Entrevista inicial, glosario y Feature Map base
│   ├── harness-prework/SKILL.md    # Validación previa: Feature Map + Graphify
│   ├── harness-work/SKILL.md       # Ciclo In-work: Plane + TDD + evidencia + commit
│   └── harness-audit/SKILL.md      # Sesión Post-work: convertir reglas rotas en lint rules
├── src/
│   ├── cli.ts                      # Entrypoint: install | refresh | verify | doctor | uninstall
│   ├── commands/
│   │   ├── install.ts              # Instalación inicial + scan + entrevista
│   │   ├── refresh.ts              # Regenera archivos managed sin perder owned
│   │   ├── verify.ts               # Verifica invisibilidad Git, symlinks y checksums
│   │   ├── doctor.ts               # Audita preparación contra INVENTORY.md y Pirámide
│   │   └── uninstall.ts            # Limpieza segura basada en MANIFEST.json
│   └── lib/
│       ├── git.ts                  # .git/info/exclude (worktree-safe) y detección tracked
│       ├── manifest.ts             # Lectura/escritura/SHA-256 y drift detection
│       ├── renderer.ts             # Render determinístico de templates + symlinks
│       ├── scanner.ts              # Detección de stack, linters, tests, UI, docs previas
│       ├── interview.ts            # Onboarding interactivo y modo --yes/--config
│       └── graphify.ts             # Invocación/estado de Graphify en .harness/graphify/
└── tests/
    ├── unit/                       # Tests de renderer, manifest, git exclude, scanner
    └── integration/                # Tests e2e sobre repos git temporales y worktrees
```

### 2.2 Project Layer (instalado de forma invisible en cualquier repo destino)

Exactamente **4 entradas no trackeadas** ocultas mediante un bloque delimitado en `git rev-parse --git-path info/exclude`:

```text
<target-repo>/
├── AGENTS.md                       # [managed] Entry point generado (embebe RTK.md)
├── RTK.md                          # [managed] Fuente de disciplina de shell
├── CLAUDE.local.md -> AGENTS.md    # [managed] Symlink para Claude Code
└── .harness/
    ├── MANIFEST.json               # [managed] Registro de archivos managed/owned + SHA-256
    ├── config.json                 # [owned]   Metadatos del repo, Plane, comandos, glosario
    ├── docs/                       # [managed] Contratos genéricos copiados
    ├── skills/                     # [managed] Las 4 skills del harness
    ├── features/                   # [owned]   Feature Map (INDEX.md + <slug>.md)
    ├── evidence/                   # [owned]   Screenshots, videos y logs de verificación
    └── graphify/                   # [owned]   Grafo determinístico de código (Graphify)
```

---

## 3. Fases de Implementación

### Fase 0 — Setup del Repositorio y Contratos Base
**Objetivo:** Dejar `llm-eval` listo con guardrails determinísticos propios (dogfooding de la Pirámide Invertida) y contratos de datos cerrados.

- [x] Inicializar proyecto Bun + TypeScript (`package.json`, `tsconfig.json` en modo estricto, scripts `test`, `typecheck`, `lint`, `check`).
- [x] Configurar **Biome** (`biome.json`) para linting y formateo determinístico.
- [x] Definir tipos/esquemas en `src/lib/types.ts` para:
  - `HarnessManifest` (`version`, `harnessVersion`, `installedAt`, `entries[]` con `path`, `ownership: "managed" | "owned"`, `kind: "file" | "symlink"`, `sha256`).
  - `ProjectConfig` (`projectName`, `plane: { workspace?, projectSlug?, projectId? }`, `commands: { lint?, typecheck?, test?, dev?, e2e? }`, `glossary: Record<string, string>`, `verification: { tool?, baseUrl? }`, `overrides: { existingAgentsTracked: boolean }`).
- [x] Redactar `docs/feature-map-spec.md` y `docs/evidence-spec.md` (formato estándar y mínimo de una feature y de sus pruebas).
- [x] Actualizar `WHAT.md` para reflejar el modelo local-first (`.harness/` como project home) y las rutas reales del CLI.

**Criterio de salida:** `bun run check` (`biome check` + `tsc --noEmit`) y `bun test` pasan en verde; contratos de `MANIFEST.json` y `config.json` congelados.

---

### Fase 1 — Motor de Invisibilidad, Manifest y Renderizado
**Objetivo:** Lograr un ciclo completo `install → verify → refresh → uninstall` determinístico, idempotente y 100% invisible para Git.

- [x] **`src/lib/git.ts`:**
  - Resolver `info/exclude` usando `git rev-parse --git-path info/exclude` (soporta repos normales y `git worktree`, donde `.git` es un archivo).
  - Gestionar un bloque delimitado (`# >>> llm-harness >>>` / `# <<< llm-harness <<<`) de forma idempotente sin tocar exclusiones preexistentes del usuario.
  - Detectar si alguno de los 4 paths (`AGENTS.md`, `RTK.md`, `CLAUDE.local.md`, `.harness/`) ya está trackeado por Git (`git ls-files`).
  - **Regla de seguridad para `AGENTS.md` ya trackeado:** nunca modificar un archivo trackeado. Si `AGENTS.md` ya está en Git, escribir `.harness/AGENTS.md`, apuntar `CLAUDE.local.md -> .harness/AGENTS.md` y registrar una advertencia explícita en `verify` con las instrucciones de override para el agente que se use.
- [x] **`src/lib/manifest.ts`:**
  - Cálculo de SHA-256, comparación de drift sobre entradas `managed`, preservación estricta de `owned` y validación de symlinks.
- [x] **Plantillas base y `src/lib/renderer.ts`:**
  - Crear `templates/RTK.md` (disciplina de shell: outputs concisos, preferencia por `rtk` si está disponible, evitar volcados masivos).
  - Crear `templates/AGENTS.template.md` (routing a fuentes de verdad, contenido embebido de `RTK.md`, glosario del proyecto, comandos verificados, rutas a `.harness/features/`, `.harness/graphify/` y `.harness/skills/`).
  - Implementar render determinístico (mismo input → salida idéntica byte a byte).
- [x] **Comandos `install`, `refresh`, `verify`, `uninstall` (versión base):**
  - `install`: configura `info/exclude`, crea estructura `.harness/`, renderiza archivos `managed`, crea `CLAUDE.local.md`, escribe `MANIFEST.json` y corre `verify`.
  - `refresh`: re-renderiza todos los `managed` desde `llm-eval` + `.harness/config.json`, sin tocar ningún archivo `owned`.
  - `verify`: valida que `git status --porcelain` no liste ningún archivo del harness, `git check-ignore` cubra las entradas no trackeadas, los symlinks resuelvan y no exista drift en `managed`.
  - `uninstall`: elimina entradas `managed` (y con `--purge` también `owned`) y limpia el bloque de `info/exclude`.

**Criterio de salida:** Suite de integración en `tests/integration/` probando:
1. Repo Git limpio (`install → verify → refresh → uninstall`).
2. Drift manual en `AGENTS.md` detectado por `verify` y corregido byte a byte por `refresh`, preservando cambios en `.harness/features/`.
3. Repo con `AGENTS.md` ya versionado en Git (0 cambios en `git status` y `git diff`).
4. Repo funcionando dentro de un `git worktree`.

---

### Fase 2 — Scanner, Entrevista de Onboarding, Feature Map y Graphify
**Objetivo:** Hacer que `install` entienda el repositorio destino e inicialice contexto real de negocio y código.

- [x] **`src/lib/scanner.ts`:**
  - Detectar ecosistema y package manager (`bun`, `pnpm`, `npm`, `yarn`, `uv`/`pip`, `cargo`, `go`, etc.).
  - Inferir comandos existentes desde `package.json` / `Makefile` / `pyproject.toml` (`lint`, `typecheck`, `test`, `dev`, `e2e`).
  - Detectar linters y verificación visual instalados (Biome, ESLint, Ruff, Playwright, Cypress).
  - Detectar instrucciones previas del repo (`CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `.github/copilot-instructions.md`) para informar al usuario durante el onboarding.
- [x] **`src/lib/interview.ts`:**
  - Entrevista interactiva breve (3–6 preguntas máximo) prellenada con los resultados del scanner:
    1. Confirmar comandos de lint / typecheck / test / dev.
    2. Identificador del proyecto en Plane (workspace / project slug).
    3. Cómo ejecutar y verificar la app (URL local, herramienta de verificación como Playwright).
    4. Términos clave iniciales del glosario de dominio (opcional).
  - Soportar `--yes` (acepta defaults del scanner sin prompts) y `--config <path>` para reproducibilidad y tests.
- [x] **Feature Map inicial:**
  - Crear `templates/feature.template.md` y generar `.harness/features/INDEX.md` al instalar.
  - Cada feature documenta: objetivo de negocio, punto de entrada / rutas, reglas de negocio, criterios de verificación y enlaces a evidencia en `.harness/evidence/<slug>/`.
- [x] **`src/lib/graphify.ts`:**
  - Detectar si el CLI de Graphify está disponible en el entorno.
  - Invocar la generación determinística apuntando su salida a `.harness/graphify/` y guardar metadata de frescura (commit `HEAD` y timestamp de última generación).
  - Degradación controlada: si Graphify no está instalado, registrar estado `missing` y mostrar el comando exacto para habilitarlo sin abortar la instalación.

**Criterio de salida:** `bun run src/cli.ts install <repo>` escanea, pregunta lo mínimo, genera `.harness/config.json`, `AGENTS.md` con comandos y glosario reales, esqueleto de Feature Map y ejecuta/valida Graphify.

---

### Fase 3 — Las 4 Skills del Flujo SDLC (`skills/`)
**Objetivo:** Codificar el flujo completo de `HOW.md` en **4 skills lean y determinísticas** que reduzcan la varianza entre sesiones de agentes.

| Skill | Etapa | Responsabilidad exacta |
| --- | --- | --- |
| `harness-onboard` | Setup inicial | Completar glosario, construir Feature Map inicial con el humano y comprobar Plane MCP + verificación runtime. |
| `harness-prework` | Pre-work | Antes de codear: verificar frescura de Graphify y Feature Map; si es feature nueva, entrevistar reglas de negocio y actualizar el Feature Map primero. |
| `harness-work` | In-work | Flujo estándar: (1) leer ticket en Plane MCP → (2) cruzar Feature Map + Graphify → (3) aclarar qué y cómo con el humano → (4) TDD primero → (5) ejecutar verificación y capturar evidencia visual/logs → (6) registrar evidencia y comentarios en Plane antes de mover estado → (7) actualizar Feature Map → (8) commit pequeño solo con aprobación humana. |
| `harness-audit` | Post-work | Auditoría opcional de sesión (si el agente detecta fricción o reglas violadas y el humano aprueba): listar reglas rotas, convertirlas en check determinístico (lint/type/test con mensaje accionable) y eliminar copias existentes del anti-patrón. |

- [x] Redactar las 4 skills en `skills/<name>/SKILL.md` siguiendo:
  - Máximo foco operativo (pasos verificables, cero relleno narrativo).
  - Respeto estricto a la tabla de Fuentes de Verdad de `WHAT.md` (evidencia antes de cambiar estado, nunca volcar transcripciones, nunca inferir completitud solo porque exista código).
  - Enlaces directos a `.harness/features/`, `.harness/graphify/` y `.harness/config.json`.
- [x] Integrar la copia/gestión de `skills/` en `install.ts` y `refresh.ts` dentro de `.harness/skills/` (marcadas como `managed` en `MANIFEST.json`) y referenciarlas desde `AGENTS.template.md` para compatibilidad uniforme con **Claude Code, pi y opencode**.
- [x] Añadir test de validación de skills (frontmatter válido, links internos no rotos, consistencia con `AGENTS.template.md`).

**Criterio de salida:** Las 4 skills existen, se instalan/refrescan automáticamente en repos destino y están enlazadas desde el `AGENTS.md` generado.

---

### Fase 4 — Comando `doctor`, Validación de Pirámide Invertida y Piloto Real
**Objetivo:** Verificar que el harness no solo esté instalado, sino operacionalmente sano, y validarlo en un repositorio real.

- [x] **Implementar `src/commands/doctor.ts`:**
  - Audita un repo destino contra `INVENTORY.md` y la Pirámide Invertida con salida estructurada (`OK` / `WARN` / `FAIL`):
    1. Invisibilidad Git y 0 drift en `MANIFEST.json` (`verify`).
    2. Base de la Pirámide: existencia de linter, typecheck y test runner configurados en `.harness/config.json`.
    3. Contexto de negocio y código: existencia de `.harness/features/INDEX.md` (con al menos 1 feature) y frescura de `.harness/graphify/` respecto a `HEAD`.
    4. Trazabilidad: proyecto Plane configurado en `.harness/config.json`.
    5. Verificación runtime: herramienta configurada (ej. Playwright) si el proyecto tiene UI.
- [ ] **Prueba piloto end-to-end en un repositorio real:**
  - Instalar con `install` y correr `verify` + `doctor`.
  - Ejecutar `harness-onboard` para poblar glosario y Feature Map inicial.
  - Completar 1 ticket real de Plane usando `harness-prework` → `harness-work` (con TDD + captura de evidencia + actualización de Plane) → `harness-audit`.
  - Validar que `git status` y `git log` del repo destino nunca muestren artefactos del harness.
  - Ajustar fricciones detectadas en plantillas, CLI o skills.

**Criterio de salida:** Piloto completado sin contaminación de Git y con todas las verificaciones de `verify` y `doctor` documentadas.

---

### Fase 5 — Capa Genérica Avanzada (Post-MVP)
**Objetivo:** Incorporar las capacidades extendidas mencionadas en `WHAT.md` una vez probado el núcleo lean.

- [ ] `profiles/GENERATING.md`: contrato para generar perfiles específicos por stack dentro de `.harness/profiles/` (nunca copiados entre proyectos).
- [ ] `docs/traceability.md`: reglas formales de clasificación de contenido entre Plane, docs del proyecto y `.harness/`.
- [ ] Biblioteca opcional de recetas/reglas de linter para anti-patrones frecuentes de LLMs (ej. `setTimeout(..., 0)` hacks, `eslint-disable` silenciosos, casts `as any`) como apoyo a `harness-audit`.
- [ ] Registro opcional de repos vinculados para ejecutar `refresh --all` cuando cambien las plantillas de `llm-eval`.

---

## 4. Riesgos Técnicos y Mitigaciones

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| Repo destino ya tiene `AGENTS.md` trackeado en Git | Alto (rompería el contrato de invisibilidad) | `git ls-files` antes de escribir; nunca tocar archivos trackeados; fallback a `.harness/AGENTS.md` + `CLAUDE.local.md` y alerta en `verify`. |
| Repo destino usa `git worktree` | Medio (`.git` es un archivo, no carpeta) | Usar siempre `git rev-parse --git-path info/exclude` en lugar de concatenar `.git/info/exclude`. |
| Agente edita `AGENTS.md` directamente | Medio (drift entre sesiones) | Checksums SHA-256 en `MANIFEST.json`, aviso explícito en cabecera de `AGENTS.md` y `refresh` idempotente. |
| Graphify o Playwright no instalados en el equipo | Medio (bloqueo en onboarding) | Detección graceful en `install` y diagnóstico accionable en `doctor` sin fallar la instalación base. |
| Skills demasiado extensas | Alto (el agente ignora prosa larga) | Regla de diseño lean: cada `SKILL.md` conciso, orientado a pasos verificables; mover reglas repetitivas a linters. |

---

## 5. Orden Recomendado de Ejecución

1. **Fase 0** (Setup Bun + Biome + tipos + ajuste de `WHAT.md`) → *base limpia*.
2. **Fase 1** (Invisibilidad Git + `MANIFEST.json` + render + `install/refresh/verify/uninstall` + tests e2e) → *núcleo determinístico*.
3. **Fase 2** (Scanner + entrevista + Feature Map + integración Graphify) → *instalación completa*.
4. **Fase 3** (Las 4 skills del SDLC) → *workflow agéntico operable*.
5. **Fase 4** (`doctor` + piloto en repo real) → *validación real*.
6. **Fase 5** (Extensión post-MVP: `profiles/`, `traceability.md`, catálogo de lint rules).
