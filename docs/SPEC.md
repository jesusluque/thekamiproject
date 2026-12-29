# Especificación de un objeto kami

Versión de referencia: SPEC 0.8 (paquetes versionados con semver por objeto).

Un objeto kami es **un paquete USD válido**. Cualquier herramienta USD que no sepa nada de kami lo abre y obtiene
geometría, materiales, física y acabados correctos. kami solo **añade** atributos con espacio de nombres (`twin:*`,
`fab:*`) que los lectores que no los conocen ignoran. Nada de lo que USD ya define se redefine.

```mermaid
flowchart TB
    A["Núcleo OpenUSD<br/><small>prims, layers, composición, variants · usda / usdc / usdz</small>"]
    B["Schemas estándar<br/><small>UsdGeom · UsdShade + MaterialX (OpenPBR) · UsdPhysics · UsdLux</small>"]
    C["Perfil kami<br/><small>Z-up, metros, defaultPrim · Looks / Bodies / Joints / Function · variantSet colorway</small>"]
    D["Extensión kami<br/><small>twin:* en Function (lógica, docs, MCP, ports, sonido) · fab:* (muelles, rozamiento, cables)</small>"]
    E["Reproductores<br/><small>visor web kami · compositor de nodos · renderer de GPU: leen el paquete tal cual</small>"]
    A --> B --> C --> D --> E
```

## 1. Anatomía del paquete

```
package/<id>/
  <id>.usda          capa raíz (Z-up, metros, frente hacia −Y)
  <id>.usdz          comprimido con texturas
  materials.mtlx     OpenPBR / MaterialX
  mcp.json           configuración lista para un cliente MCP
  spec.json          especificación de origen y escenario de demostración
  renders/           fotos de referencia frente a renders del gemelo
```

Dentro del USD, bajo el prim raíz `/<Obj>`:

| Prim | Contenido |
|---|---|
| `Looks` | materiales; los acabados alternativos son un variant set `colorway` |
| `Bodies/<body>` | cuerpos rígidos (`RigidBodyAPI`, `MassAPI`) con sus piezas |
| `Joints` | articulaciones: revolute, prismatic, screw, ball, fixed |
| `Cables`, `PhysicsScene` | cables grabados (como sublayer) y escena física |
| `Function` | **el comportamiento**: controls, states, behaviors, effects, ports, documentación y manifiesto MCP |

## 2. El prim Function

| Atributo | Qué lleva |
|---|---|
| `twin:script:python`, `twin:script:js` | la lógica, en los dos lenguajes |
| `twin:script:sha256` | huella de la lógica, para verificar que todos ejecutan el mismo código |
| `twin:api` | versión del contrato (1) |
| `twin:doc:*` | resumen, cómo se usa, states, leyes con fuentes citadas, límites, alias |
| `twin:examples` | al menos 3 ejemplos comprobados en los dos lenguajes |
| `twin:port:<id>` | cada conector real del objeto |
| `twin:sound` | síntesis de su propio sonido |
| `twin:compat` | predicados y acciones compatibles con simuladores de robótica (encendido, abierto, temperatura…) |
| `twin:mcp:manifest` | las herramientas MCP del objeto (formato 1.2), generadas desde el propio USD |
| `twin:version`, `twin:version_date`, `twin:content_sha256` | versión semver y huella del contenido |
| `twin:emulator` | (opcional) núcleo emulado que ejecuta software de terceros, con su procedencia |

### 2.1 Controls → State → Behaviors → Effects

- **Controls**: lo que se puede accionar (botón, interruptor, rueda, deslizador), con rango, valor por defecto,
  rótulo y la articulación que mueve.
- **State**: variables internas con unidad y rango.
- **Behaviors**: una ley por estado: `set` (asignación), `lag` (retardo de primer orden con constante de tiempo) u
  `ode` (derivada temporal).
- **Effects**: `emissive`, `material_param`, `visibility`, `joint`, `light`, `scale`, `polyline`, `cable`,
  `emulator_framebuffer`.

### 2.2 Contrato de ejecución

```
init()                         → estado inicial
step(state, controls, t, dt)   → estado siguiente
effects(state, controls, t)    → efectos visibles y audibles
```

- Se ejecuta a **30 fps × 20 subpasos** (1/600 s).
- **Python = JS**: error relativo ≤ 1e‑9; los objetos sensibles al historial son idénticos bit a bit (solo se usan
  `+ − × ÷ sqrt floor`, matemática estilo fdlibm).
- **Sandbox**: lista blanca de sintaxis: sin imports, sin acceso a atributos, sin dunders, builtins vacíos. Un script
  hostil se rechaza.
- **Frame 0**: un guion que empieza en t = 0 recalcula el frame 0 con los controls de t = 0.

## 3. Ports y enlaces

Un port es **el conector real en el punto de unión**, con su género.

| Campo | Qué es | Ejemplos |
|---|---|---|
| Interface | conector normalizado | RCA (IEC 60130‑9), F (IEC 61169‑24), jack 3,5/6,35 mm, XLR, DIN, SCART, USB, IEC 60320, enchufes, pilas (IEC 60086) |
| Signal | el estándar que transporta | `ntsc_m_rf`, `pal_i_rf`, `cvbs_pal`, `line_consumer`, `midi_1_0`, `mains_230v_50hz`, DC con voltios y polaridad |
| Fields | magnitudes ISO 80000 en unidades canónicas | `mass` (kg), `illuminance` (lx), `sound_pressure_level` (dB re 20 µPa), `dc_voltage` (V) |

- Los ids se leen como un esquema de cableado: `<función>_<conector>`, p. ej. `rf_out_rca`, `power_in_nema1_15`,
  `rom_in_gb_cart_slot_32`.
- **Reglas de unión**: macho con hembra. Lo demás necesita un *utility twin* (adaptador real: `util_rca_to_f`,
  `util_psu_nes`, pilas…). Una señal no aceptada se rechaza con un error JSON‑RPC −32602 que **nombra el adaptador**
  necesario.
- **Enlaces**: los valores se copian en cada subpaso (un subpaso de latencia, independiente del orden). Los objetos
  cooperan por enlaces, **nunca se anidan**.
- **Alimentación**: cada objeto alimentado declara `power_in_<conector>` con un suministro supuesto, así funciona
  solo; si se enlaza un suministro real (red, fuente, pilas), uno inadecuado lo apaga.

## 4. Objetos que ejecutan software (SPEC 0.8)

Un objeto que ejecuta software de terceros declara `twin:emulator` (núcleo con licencia libre, con su procedencia),
que aporta el runtime y **nunca va embebido**. La lógica en lista blanca sigue gobernando alimentación, arranque y
pilas, y mueve el núcleo con `emu_run`, `emu_epoch` y `emu_frames`. La imagen y el sonido cumplen *apagado significa
apagado*. El software llega por un port desde un objeto aparte (por ejemplo, un cartucho).

## 5. Sonido

`twin:sound` describe fuentes `sine`, `square`, `saw`, `noise` o `sample`, con parciales, envolvente ADSR, posición y
directividad. El reproductor lo sintetiza en vivo, a nivel absoluto (94 dB SPL = −18 dBFS).

## 6. Agentes (MCP)

Cada objeto es un servidor MCP. Sus herramientas salen del manifiesto del USD (`press_*`, `set_*`, `toggle_*`,
`get_state`, `describe`…). El visor web añade herramientas de mundo (`list_objects`, `operate`, `advance`,
`run_script`, `twin_connect`, `twin_view`…) y de flujos.

## 7. Escenas

Una escena es un JSON portable entre reproductores:

```json
{
  "objects": [
    {"package": "zx_spectrum",   "position": [-0.35, 0, 0], "yaw": 0},
    {"package": "util_rca_to_f", "position": [-0.05, 0, 0], "yaw": 0},
    {"package": "jvc_c1455",     "position": [ 0.25, 0, 0], "yaw": 0}
  ],
  "links": ["zx_spectrum.rf_out_rca -> util_rca_to_f.rf_in_rca",
            "util_rca_to_f.rf_out_f -> jvc_c1455.rf_in_f"],
  "script": ["zx_spectrum.toggle_power {\"on\": true}",
             "jvc_c1455.press_main_power {}",
             "jvc_c1455.set_tuning {\"value\": 0.28869, \"over\": 0.8}",
             "wait 6"]
}
```

Pasos: `<id>.<tool> {json}` llama a una herramienta; `<id>: <script>` usa la gramática del runtime; `wait <s>` avanza
el mundo.

## 8. Calidad y verificación

| Comprobación | Qué garantiza |
|---|---|
| dimcheck | ±1 mm frente a las dimensiones oficiales |
| física | sin penetraciones en reposo, sin colisiones al barrer cada articulación, sin vuelcos |
| twin_test | Python = JS, repetición del escenario de demostración, lista blanca, sonido |
| twin:examples | ejemplos ejecutados en todos los reproductores |
| paridad | el mismo guion da los mismos estados finales (1e‑6 relativo) en todos los reproductores |
| links_check | los enlaces permanentes funcionan en vivo en Python y JS |
