# thekamiproject

**kami da alma a los objetos USD.** Un objeto kami es un *gemelo digital ejecutable* de un producto real: su forma al
milímetro, sus materiales y su física **y además lo que hace**, todo dentro de un único fichero USD. El objeto ejecuta
su propia lógica, se conecta con otros objetos por puertos estándar (los conectores reales: RCA, jack, pilas…) y lo
manejan tanto personas (en un visor web) como agentes de IA (cada objeto es un servidor MCP).

![Braun ET66 tras 12+3= y Game Boy arrancando, ejecutados desde la lógica de su USD](docs/img/hero_et66_gameboy.jpg)

- Web del proyecto: [GitHub Pages](https://jesusluque.github.io/thekamiproject/) (carpeta `docs/`)
- Especificación: [docs/SPEC.md](docs/SPEC.md)
- Catálogo de los 322 objetos: [docs/CATALOG.md](docs/CATALOG.md) (generado con `tools/catalog.py`)
- Escenas de ejemplo ejecutables: [examples/scenes](examples/scenes) (`node kami/bin/kami-scene.mjs <escena>.json`)

| Carpeta | Qué es |
|---|---|
| `kami/` | Visor web: three.js lee el USD tal cual y ejecuta la lógica del gemelo en vivo con física MuJoCo (WASM); lo manejan tools MCP y un chat |
| `kamiUE5/` | El lado Unreal Engine 5 |
| `deploy/kami/`, `deploy/kamiusd/` | Workers de Cloudflare de kami.lucab.co.uk y kamiusd.lucab.co.uk |
| `docs/` | Web del proyecto (GitHub Pages), especificación y catálogo |
| `examples/scenes/` | Escenas portables (objetos, enlaces y guion) con su resultado `.kami.json` |
| `tools/` | Utilidades del repo (catálogo) |

Los paquetes de los gemelos (USD, texturas, renders) no van en git: están en los buckets privados de R2.

---

## Cómo funciona: la lógica de un objeto kami

USD describe **qué es** una cosa (geometría, materiales, cuerpos rígidos, articulaciones). kami añade un prim
`Function` que describe **qué hace**. Su lógica es siempre la misma cadena:

```mermaid
flowchart LR
    U(["Persona o agente (MCP)"]) -->|"pulsa, gira, desliza"| C["Controls<br/><small>botones, ruedas, interruptores</small>"]
    P(["Otro objeto"]) -->|"puerto de entrada<br/><small>cartucho, pila, señal RF</small>"| S
    C --> S["State<br/><small>variables internas con unidad</small>"]
    S -->|"step(state, controls, t, dt)<br/>30 fps × 20 subpasos"| S
    S --> B["Behaviors<br/><small>leyes: set · lag · ode</small>"]
    B --> E["Effects<br/><small>articulaciones, luz, emisivo,<br/>visibilidad, sonido, pantalla</small>"]
    E --> V(["Lo que se ve y se oye"])
    S -->|"puerto de salida"| O(["Otro objeto"])
```

1. **Controls**: lo que se puede tocar del objeto real, con su rango y su rótulo (`OFF/ON`, `VOL`, `CONTRAST`).
2. **State**: lo que el objeto "sabe" en cada instante (tensión de las pilas, fase de arranque, ángulo de una aguja).
3. **Step**: una función pura `step(state, controls, t, dt)` que avanza el estado. Se ejecuta a 30 fotogramas por
   segundo con 20 subpasos, y existe en Python y en JavaScript con resultados idénticos (error relativo ≤ 1e‑9).
4. **Behaviors**: las leyes que gobiernan cada estado: asignación directa (`set`), retardo de primer orden (`lag`) o
   ecuación diferencial (`ode`).
5. **Effects**: cómo el estado se convierte en algo visible o audible: mover una articulación, encender un LED,
   cambiar un material, mostrar una pantalla, sonar.
6. **Ports**: los conectores reales del objeto. Un enlace copia valores de un puerto de salida a uno de entrada en cada
   subpaso. Los objetos **cooperan por enlaces, nunca se anidan**: una consola no contiene su cartucho, una TV no
   contiene su antena.

La lógica viaja **dentro del USD** (`twin:script:python`, `twin:script:js`, con su `sha256`), así que todos los
reproductores (visor web, compositor de nodos, renderer de GPU) ejecutan el mismo código y llegan a los mismos
estados. Nunca se reescribe la lógica para un reproductor.

---

## Ejemplo: la Game Boy arranca cuando le meten un cartucho

La Game Boy (DMG‑01) y cada cartucho son **dos paquetes USD distintos**. El cartucho no está dentro de la consola: se
enlaza por su conector real, el borde de 32 contactos del Game Pak con la ranura DMG‑09.

```mermaid
flowchart LR
    BAT["util_battery_lr6<br/><small>4 × AA</small>"] -->|"power_in_lr6<br/>tensión, carga"| GB
    CART["gb_cart_tobu_tobu_girl<br/><small>Game Pak con su ROM</small>"] -->|"rom_out_gb_cart_edge_32 →<br/>rom_in_gb_cart_slot_32<br/>insertion_depth · seated"| GB
    GB["gameboy_dmg01"] -->|"phones_out_trs35"| HP(["auriculares"])
    GB -->|"sound_out_acoustic"| MIC(["micrófono / cámara"])
```

Lo que pasa al encender, paso a paso, tal como lo calcula la lógica del propio objeto:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Apagada
    Apagada --> BootROM: OFF/ON a ON y pilas ≥ 3,7 V
    BootROM --> Logo: 64 ms
    Logo --> Pausa: el logo baja al centro (4,2 s), «ding»
    Pausa --> Juego: a los 5,59 s, cartucho presente
    Pausa --> Bloqueada: sin cartucho
    Juego --> Colgada: se saca el cartucho en marcha
    Juego --> Apagada: OFF
    Bloqueada --> Apagada: OFF
```

1. **El cartucho entra.** El enlace con el cartucho rellena `cart_depth` (milímetros insertados) y `cart_in` (asentado
   en los contactos). Un cartucho a medio meter **bloquea** el interruptor: la pestaña del OFF/ON no puede pasar,
   igual que en la consola real.
2. **Se enciende.** `on = 1` si el interruptor está en ON y las pilas dan al menos 3,6 V. La tensión sale de la curva
   de descarga de 4 pilas alcalinas bajo carga; el LED rojo de batería se atenúa cuando se agotan.
3. **La ROM de arranque.** `cart_boot` guarda si había cartucho en el bus en el momento de encender (la ROM de
   arranque lee su cabecera). El registro `SCY` baja de 100 a 0 y el logo se desliza hasta el centro en 4,2 s; suena
   el «ding» en el canal 1 de sonido, con su envolvente.
4. **La comprobación.** A los 5,59 s la ROM compara el logo de la cabecera: con cartucho pasa a la fase 5 y entrega el
   control al programa en `$0100`; sin cartucho se queda bloqueada (fase 4, el recuadro negro).
5. **El juego corre de verdad.** Un SoC emulado (`twin:emulator = gboy.ts`, núcleo MIT) ejecuta la ROM del cartucho.
   La lógica del objeto sigue gobernando lo físico (alimentación, arranque, pilas) y cuenta los fotogramas que el
   emulador debe producir: 70 224 ciclos de un reloj de 4,194304 MHz, es decir 59,7275 Hz. La imagen de 160 × 144 en
   4 tonos aparece en la pantalla del modelo y el audio sale por su altavoz. Apagado significa apagado: sin
   alimentación no hay imagen ni sonido.
6. **Si se saca el cartucho en marcha**, la consola se cuelga (fase 6), como la real.

Comprobado en kami con las escenas de [`examples/scenes`](examples/scenes):

| Escena | Resultado al final |
|---|---|
| [`gameboy_cartridge_boot`](examples/scenes/gameboy_cartridge_boot.json): pilas + cartucho metido + ON | `cart_depth` 60 mm, `cart_in` 1, `phase` 5 (juego), `emu_run` 1, 279 fotogramas emulados a los 10,3 s |
| [`gameboy_no_cartridge`](examples/scenes/gameboy_no_cartridge.json): ON sin cartucho | `cart_in` 0, `phase` 4 (bloqueada), `emu_run` 0 |

Cuatro ROMs libres con su licencia (Tobu Tobu Girl, Libbet and the Magic Floor, 2048‑gb, dmg‑acid2) vienen como
gemelos de cartucho; cada una tiene *hashes* dorados del framebuffer que las pruebas repiten en Python y JavaScript.

![Tobu Tobu Girl corriendo en el gemelo de la Game Boy](docs/img/tobu_tobu_girl.jpg)

---

## Ejemplo descriptivo: el reloj de estación suizo

![Reloj de estación suizo (Mondaine, SBB)](docs/img/swiss_clock_hero.jpg)

El reloj de estación de los ferrocarriles suizos (esfera de Hans Hilfiker, 1944; segundero rojo con disco, 1953) es el
mejor ejemplo de por qué un objeto necesita **lógica** además de forma. Su segundero **no** da la vuelta en 60
segundos: la da en unos 58,5, **se para en las 12 y espera** el impulso de minuto del reloj maestro de la estación.
Cuando llega el impulso, el minutero salta de golpe y el segundero vuelve a arrancar.

```mermaid
flowchart LR
    M["Reloj maestro<br/><small>master_s (DCF77 / GPS)</small>"] -->|"cruza un minuto"| B{"boundary"}
    B -->|"línea de impulsos ON"| P["pulse"]
    B -->|"línea OFF"| OW["owed + 1<br/><small>impulsos pendientes</small>"]
    OW -->|"vuelve la línea:<br/>uno por segundo"| P
    P --> MIN["minutes + 1<br/><small>el minutero salta en ~0,2 s</small>"]
    P --> SW["sweep_s = 0<br/><small>se suelta el segundero</small>"]
    SW -->|"una vuelta en 58,5 s"| W["waiting<br/><small>parado en las 12</small>"]
    W --> B
```

- **Controls**: `HOUR`, `MIN`, `SEC` (poner en hora el maestro y el reloj juntos), `WARP` (acelerar el tiempo),
  `IMPULSE` (cortar la línea de impulsos), `DRIFT` (error de la base de tiempos en ppm), `QUARTZ` (modo de pila de la
  versión de pared, que avanza a saltos de 1 s y es autónomo).
- **State**: `master_s` (hora del maestro), `local_s` (base de tiempos propia, con su deriva), `sweep_s` (tiempo desde
  que se soltó el segundero), `waiting`, `owed` (impulsos perdidos mientras la línea estaba cortada), `behind_min`
  (minutos de retraso respecto al maestro).
- **Behaviors**: si se corta la línea, el reloj acumula impulsos debidos; al volver, los recupera uno por segundo hasta
  ponerse en hora. El minutero salta con una constante de tiempo de 0,05 s.
- **Effects**: `min_shown` mueve las articulaciones del minutero y la aguja horaria; `sec_deg` mueve el segundero.
- **Ports**: `reference_in_data` (la señal del reloj maestro) y `time_out_data` (la hora que muestra).

Así, el mismo paquete USD que cualquier herramienta abre como un reloj bien modelado, en kami **funciona como el
reloj de la estación**: se para, espera y salta. La escena
[`swiss_clock_impulse.json`](examples/scenes/swiss_clock_impulse.json) lo pone a las 10:08:50, deja que salte el
minuto, corta la línea dos minutos (el reloj se queda en las 10:09 con el segundero esperando) y, al restablecerla,
recupera los impulsos hasta las 10:11. Y un agente puede preguntarle la hora, cortarle la línea o adelantarlo
por MCP con herramientas que se generan solas desde el USD.

---

## Licencia y datos

Repositorio privado. Las ROMs de los cartuchos son libres y llevan su licencia en su paquete. Las imágenes de
`docs/img` son renders de los propios gemelos, sin fotos de terceros.
