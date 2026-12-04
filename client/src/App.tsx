import { useEffect, useMemo } from 'react';
import { ArrivalFlow } from './arrival/ArrivalFlow';
import { createBrowserAssetLoader } from './assets/browser-loader';
import { loadBundledFonts } from './assets/fonts';
import { startAudio } from './audio/audio-runtime';
import { bus } from './bus';
import { GameCanvas } from './GameCanvas';
import { AssetsContext } from './ui/assets-context';

export function App() {
  const assets = useMemo(() => createBrowserAssetLoader(), []);

  // Sounds stay silent until the User turns a toggle on (Req 28.1).
  useEffect(() => startAudio({ assets, bus }), [assets]);

  useEffect(() => {
    void loadBundledFonts(assets);
    return bus.on('asset:error', (e) =>
      console.warn(`Asset ${e.path} refused or failed: ${e.message}`),
    );
  }, [assets]);

  // The arrival screens (loader, Avatar_Customizer, Seance_Mirror) come before the World;
  // the Phaser canvas mounts only on the World screen.
  return (
    <AssetsContext.Provider value={assets}>
      <main className="app">
        <ArrivalFlow
          assets={assets}
          pathname={window.location.pathname}
          world={(session, media) =>
            session === null ? null : (
              <GameCanvas
                assets={assets}
                session={{
                  spaceId: session.spaceId,
                  userId: session.user.id,
                  spaceName: session.spaceName,
                }}
                media={media}
              />
            )
          }
        />
      </main>
    </AssetsContext.Provider>
  );
}
