# Simulador Estructural de Puente Warren 3D

Simulacion estructural interactiva en 3D de un puente metalico de cercha Warren con analisis de esfuerzos en tiempo real, carga movil, viento lateral, ciclo dia/noche y falla progresiva.

## Stack tecnico

- **Modelado 3D**: Blender 4.2 (`bpy` + exportacion glTF 2.0 `.glb` en `blender/`)
- **Motor grafico**: Three.js (geometria perfilada, materiales PBR, agua Gerstner y post-procesado HDR adaptativo)
- **Motor estructural**: Solver de cercha espacial en TypeScript (`src/simulation/trussEngine.ts`)
- **Interfaz**: React 19, TypeScript, Tailwind CSS y Vite

## Estructura del proyecto

- `blender/`: Scripts de modelado en Blender (`bpy`) y modelos exportados en `.glb`.
- `src/simulation/`: Motor de analisis estructural, fisica de agua, terreno, ciclo solar, LOD e inspeccion.
- `src/three/`: Controlador de escena Three.js, geometria del puente, camion de carga, entorno y audio procedural.
- `src/components/`: HUD de telemetria, panel de control y tooltip de inspeccion 3D.

## Comandos principales

```bash
# Instalar dependencias
bun install

# Servidor de desarrollo
bun run dev

# Ejecutar pruebas unitarias
bun test

# Verificacion de tipos
bun run lint

# Compilar para produccion
bun run build
```
