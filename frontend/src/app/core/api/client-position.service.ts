import { DestroyRef, inject, Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ClientPositionService {
  private latest: string | null = null;
  private watching: number | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.watching !== null) navigator.geolocation.clearWatch(this.watching);
    });
  }

  /**
   * Dernière position connue (« latitude;longitude;précision »). Le premier appel demande
   * l’autorisation au navigateur ; un refus n’empêche pas de travailler.
   */
  current(): string | null {
    if (this.watching === null && typeof navigator !== 'undefined' && navigator.geolocation) {
      this.watching = navigator.geolocation.watchPosition(
        ({ coords }) => {
          this.latest = [
            coords.latitude.toFixed(6),
            coords.longitude.toFixed(6),
            Math.round(coords.accuracy),
          ].join(';');
        },
        (error) => {
          if (error.code === error.PERMISSION_DENIED) this.latest = null;
        },
        { enableHighAccuracy: true, maximumAge: 60_000 },
      );
    }
    return this.latest;
  }
}
