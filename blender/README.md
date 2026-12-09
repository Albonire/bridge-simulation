# Modelado 3D en Blender

Este directorio contiene los scripts de automatizacion en Python (`bpy`) y las exportaciones en formato glTF 2.0 (`.glb`) utilizadas como base geometrica y de proporciones para el simulador estructural en Three.js.

## Estructura

- `scripts/build_warren_bridge.py`: Ensamblaje parametrico de la cercha Warren (luz de 48.0 m, 8 tramos de 6.0 m, ancho de 7.6 m y altura de cercha de 5.4 m), vigas transversales, tablero y estribos de concreto.
- `scripts/build_test_truck.py`: Modelado del camion de ensayo de 3 ejes (chasis, cabina, volco y ruedas) con materiales PBR Principled BSDF.
- `exports/warren_bridge.glb`: Exportacion glTF 2.0 binaria de la estructura del puente.
- `exports/test_truck.glb`: Exportacion glTF 2.0 binaria del vehiculo de carga.

## Parametros de exportacion (Blender 4.2)

- Formato: `glTF Binary (.glb)`
- Sistema de coordenadas: `+Y Up` (`export_yup=True`)
- Modificadores aplicados: `Bevel` en aristas estructurales (`export_apply=True`)
- Materiales: `Principled BSDF` (acero estructural, asfalto, concreto, pintura automotriz y caucho)

## Regeneracion desde Blender

Para regenerar los modelos `.glb` en modo headless desde Blender 4.2+:

```bash
blender --background --python blender/scripts/build_warren_bridge.py
blender --background --python blender/scripts/build_test_truck.py
```
