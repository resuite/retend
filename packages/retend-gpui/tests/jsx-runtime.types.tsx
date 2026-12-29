import type {
  GpuiElementResizeEvent,
  GpuiFileDragEvent,
  GpuiWheelEvent,
} from '../source/index';

function jsxTypingProbe() {
  const handleClick = () => {};
  const handleWheel = (event: GpuiWheelEvent) => {
    const mode: 0 | 1 = event.deltaMode;
    const phase: 'started' | 'moved' | 'ended' | 'cancelled' = event.touchPhase;
    void [
      mode,
      phase,
      event.deltaX,
      event.deltaY,
      event.clientX,
      event.ctrlKey,
    ];
  };
  const validDiv = (
    <div
      onWheel={handleWheel}
      onWheel--once={handleWheel}
      style={{
        width: 120,
        opacity: 0.5,
        backgroundColor: '#ff0000',
        transitionProperty: ['width', 'opacity', 'backgroundColor'],
        transitionDuration: '.2s',
        transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
        boxShadow: '0 1px 2px #0000000d',
        focused: { borderColor: '#000000', boxShadow: 'none' },
        backgroundImage: 'linear-gradient(#ff7a1a, #f05a00 52%, #d94a00)',
        maskImage:
          'linear-gradient(to bottom, transparent, black 10%, black 90%, transparent)',
        borderStyle: 'dashed',
        focusVisible: {
          outlineWidth: 2,
          outlineColor: '#0b0b0b',
          outlineOffset: 2,
        },
      }}
    />
  );
  const validTextarea = (
    <textarea value="hello" placeholder="Write here" minRows={2} maxRows={4} />
  );
  const validButton = (
    <button disabled onClick={handleClick}>
      Save
    </button>
  );

  const validPlaceholder = (
    <input placeholder="Name" style={{ placeholder: { color: '#777777' } }} />
  );
  const validAudio = (
    <audio
      src="file:///sound.mp3"
      autoPlay
      loop={false}
      muted
      volume={0.4}
      onEnded--once={handleClick}
      onError--once={handleClick}
    />
  );

  const handleResize = (event: GpuiElementResizeEvent) => void event.width;
  const handleDrop = (event: GpuiFileDragEvent) => void event.files;
  const validSearch = (
    <input type="password" maxLength={8} readOnly ariaLabel="Password" />
  );
  const validAnchored = (
    <anchored anchor={null} modal role="dialog">
      <div capturePointer onResize={handleResize} onDrop={handleDrop} />
    </anchored>
  );

  const invalidDivPlaceholder = (
    // @ts-expect-error placeholder styles are only available on text controls
    <div style={{ placeholder: { color: 'red' } }} />
  );
  // @ts-expect-error placeholder styles may only change text color
  const invalidPlaceholder = <input style={{ placeholder: { padding: 8 } }} />;
  // @ts-expect-error volume values must be numbers
  const invalidAudio = <audio volume="loud" />;

  // @ts-expect-error unknown roles never reach screen readers
  const invalidRole = <div role="banner" />;
  // @ts-expect-error only inputs can limit their length
  const invalidLength = <textarea maxLength={8} />;
  // @ts-expect-error textarea values are strings
  const invalidTextarea = <textarea value={123} />;
  // @ts-expect-error tabIndex is numeric
  const invalidDiv = <div tabIndex="0" />;

  void [
    validDiv,
    validTextarea,
    validButton,
    validPlaceholder,
    validAudio,
    validSearch,
    validAnchored,
    invalidRole,
    invalidLength,
    invalidPlaceholder,
    invalidDivPlaceholder,
    invalidAudio,
    invalidTextarea,
    invalidDiv,
  ];
}

void jsxTypingProbe;
