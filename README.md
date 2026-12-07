# Sound Output Manager

Extensión de GNOME Shell (49–51) para el menú **Salida de sonido** de los ajustes rápidos:

- **Renombrar** cada salida («HDMI / DisplayPort 2 – GB203…» → «Monitor LG»).
- **Ocultar** las que no usas (p. ej. el audio HDMI de los monitores).
- Entrada **Gestionar salidas…** en el propio menú, que abre las preferencias.

Solo cambia lo que muestra GNOME: PipeWire y las apps siguen viendo todos los dispositivos.

## Instalación

```bash
./install.sh
```

En Wayland, cierra sesión y vuelve a entrar la primera vez. Después, los cambios en preferencias se aplican al momento.

## Cómo identifica cada salida

Clave = descripción de la tarjeta + puerto (`GB203 High Definition Audio Controller#hdmi-output-1`), que no cambia aunque cambie el perfil de la tarjeta. Las salidas sin puerto usan el nombre del sink de PipeWire.

## Licencia

[MIT](LICENSE)
