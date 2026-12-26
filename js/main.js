'use strict';

build();
if (typeof resized === 'function') resized();
reset();
startAwayClock();
renderer.setAnimationLoop(frame);
