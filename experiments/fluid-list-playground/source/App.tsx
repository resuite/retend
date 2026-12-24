import { OptionsPanel } from './components/OptionsPanel';
import { Stage } from './components/Stage';
import { PlaygroundScope, usePlaygroundData } from './state';

export function App() {
  const playground = usePlaygroundData();

  return (
    <PlaygroundScope.Provider value={playground}>
      <Page />
    </PlaygroundScope.Provider>
  );
}

function Page() {
  return (
    <main class="page">
      <header>
        <h1>FluidList playground</h1>
        <p>
          Change the options on the left and use the buttons to change the list.
          Click a tile to remove it. Turn the speed up to watch moves in slow
          motion.
        </p>
      </header>
      <OptionsPanel />
      <Stage />
    </main>
  );
}
