import { coarsen, type Order } from './coarsen';

const desk = self as unknown as { onmessage: ((event: MessageEvent<Order>) => void) | null; postMessage(shapes: unknown, moved: Transferable[]): void };
desk.onmessage = ({ data }): void => {
  void coarsen(data).then((shapes) => desk.postMessage(shapes, shapes.map(({ index }) => index.buffer)));
};
