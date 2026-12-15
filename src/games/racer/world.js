// The race simulation: phases (rolling start -> race), bots, collisions, ranking.
import { CFG, stepCar, collideCars, placeOnGrid } from './physics.js';
import { aiControl } from './ai.js';

export class World {
  constructor(T, { laps = 5 } = {}) {
    this.T = T;
    this.laps = laps;
    this.cars = []; // simulated here (player + bots)
    this.remotes = []; // simulated on other machines (multiplayer)
    this.phase = 'roll';
    this.t = -CFG.ROLL_TIME; // seconds since the green flag (negative while rolling)
    this.events = [];
    this.finishCount = 0;
  }

  addCar(car, slot) {
    placeOnGrid(car, this.T, slot);
    this.cars.push(car);
    return car;
  }

  all() {
    return this.remotes.length ? this.cars.concat(this.remotes) : this.cars;
  }

  step(dt) {
    if (this.phase === 'roll' && this.t >= 0) {
      this.phase = 'race';
      this.events.push({ t: 'green' });
      for (const c of this.cars) c.lapStartT = 0;
    }
    this.t += dt;
    const env = { phase: this.phase, t: this.t, laps: this.laps, others: this.all() };

    for (const car of this.cars) {
      if (car.isBot && car.state === 'run' && !car.finished) car.inp = aiControl(car, this.T, env, dt);
      stepCar(car, this.T, dt, env);
    }
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) collideCars(this.cars[i], this.cars[j], false);
    }
    for (const car of this.cars) for (const r of this.remotes) collideCars(car, r, true);

    for (const car of this.cars) {
      if (car.finished && car.finishPos === null) {
        this.finishCount++;
        car.finishPos = this.finishCount;
      }
      for (const ev of car.events) this.events.push({ ...ev, car });
      car.events.length = 0;
    }
  }

  ranking() {
    const list = this.all().slice();
    list.sort((a, b) => {
      if (a.finished && b.finished) return a.finishT - b.finishT;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.prog - a.prog;
    });
    return list;
  }
}
