import { DestroyRef, Injector } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClientPositionService } from './client-position.service';

describe('ClientPositionService', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('suit la position du navigateur et l’oublie si l’autorisation est retirée', () => {
    let accept!: PositionCallback;
    let refuse!: PositionErrorCallback;
    const watchPosition = vi.fn((success: PositionCallback, failure: PositionErrorCallback) => {
      accept = success;
      refuse = failure;
      return 1;
    });
    vi.stubGlobal('navigator', { geolocation: { watchPosition, clearWatch: vi.fn() } });
    const injector = Injector.create({
      providers: [
        { provide: ClientPositionService, useFactory: () => new ClientPositionService() },
        { provide: DestroyRef, useValue: { onDestroy: vi.fn() } },
      ],
    });
    const service = injector.get(ClientPositionService);

    expect(service.current()).toBeNull();
    accept({ coords: { latitude: 14.6928, longitude: -17.4467, accuracy: 19.6 } } as GeolocationPosition);
    expect(service.current()).toBe('14.692800;-17.446700;20');
    refuse({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
    expect(service.current()).toBeNull();
    expect(watchPosition).toHaveBeenCalledTimes(1);
  });
});
