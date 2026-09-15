import { Peer } from "./native-transport.mjs";

// ENet can mark multiple peers disconnected before delivering their separate
// JS disconnect callbacks. Sessions can still contain such a peer while other
// callbacks broadcast avatar removal, trade cancellation or friend feedback.
export class ConnectedPeer extends Peer {
  send(...packets) {
    if (this.native?.connected !== true) return;
    return super.send(...packets);
  }
}
