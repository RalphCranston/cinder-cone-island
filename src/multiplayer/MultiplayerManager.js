import Peer from 'peerjs';
import * as THREE from 'three';

export class MultiplayerManager {
  constructor(scene) {
    this.scene = scene;
    this.peer = null;
    this.conn = null;
    this.isConnected = false;
    this.isHost = false;
    this.roomCode = null;
    this.mode = null;
    
    this.onConnected = () => {};
    this.onDisconnected = () => {};
    this.onMessage = (type, payload) => {};
    this.onError = (err) => {};

    this.remoteAvatar = new THREE.Group();
    this.initAvatar();
    this.scene.add(this.remoteAvatar);
    this.remoteAvatar.visible = false;
    
    this.lastSendTime = 0;
  }

  initAvatar() {
    const headGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x2288ff });
    this.head = new THREE.Mesh(headGeo, headMat);
    
    const visorGeo = new THREE.BoxGeometry(0.22, 0.08, 0.05);
    const visorMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 0.02, 0.1);
    this.head.add(visor);
    
    const handGeo = new THREE.BoxGeometry(0.08, 0.08, 0.15);
    const handMat = new THREE.MeshStandardMaterial({ color: 0xffddaa });
    this.leftHand = new THREE.Mesh(handGeo, handMat);
    this.rightHand = new THREE.Mesh(handGeo, handMat);
    
    this.remoteAvatar.add(this.head);
    this.remoteAvatar.add(this.leftHand);
    this.remoteAvatar.add(this.rightHand);
  }

  generateCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  async hostRoom(mode) {
    this.mode = mode;
    this.isHost = true;
    this.roomCode = this.generateCode();
    const peerId = `cci-${this.roomCode}`;
    
    return new Promise((resolve, reject) => {
      this.peer = new Peer(peerId);
      this.peer.on('open', (id) => {
        resolve({ code: this.roomCode });
      });
      this.peer.on('connection', (conn) => {
        this.setupConnection(conn);
      });
      this.peer.on('error', (err) => {
        this.onError(err);
        reject(err);
      });
    });
  }

  async joinRoom(code) {
    this.isHost = false;
    this.roomCode = code.toUpperCase();
    const targetId = `cci-${this.roomCode}`;
    
    return new Promise((resolve, reject) => {
      this.peer = new Peer();
      this.peer.on('open', (id) => {
        const conn = this.peer.connect(targetId);
        conn.on('open', () => {
          this.setupConnection(conn);
          resolve({ mode: this.mode, peerId: targetId });
        });
      });
      this.peer.on('error', (err) => {
        this.onError(err);
        reject(err);
      });
    });
  }

  setupConnection(conn) {
    this.conn = conn;
    this.isConnected = true;
    this.remoteAvatar.visible = true;
    
    this.conn.on('data', (data) => {
      try {
        const { type, payload } = data;
        this.handleMessage(type, payload);
        this.onMessage(type, payload);
      } catch (e) {
        console.error('Failed to parse message', e);
      }
    });
    
    this.conn.on('close', () => {
      this.disconnect();
    });
    
    this.onConnected();
  }

  send(type, payload) {
    if (!this.isConnected || !this.conn) return;
    this.conn.send({ type, payload });
  }

  disconnect() {
    this.isConnected = false;
    this.remoteAvatar.visible = false;
    if (this.conn) this.conn.close();
    if (this.peer) this.peer.destroy();
    this.conn = null;
    this.peer = null;
    this.onDisconnected();
  }

  handleMessage(type, payload) {
    if (type === 'pose') {
      const { headPos, headQuat, leftPos, rightPos } = payload;
      this.head.position.fromArray(headPos);
      this.head.quaternion.fromArray(headQuat);
      this.leftHand.position.fromArray(leftPos);
      this.rightHand.position.fromArray(rightPos);
    } else if (type === 'mode') {
      this.mode = payload.mode;
    }
  }

  sendPlayerPose(headPos, headQuat, leftPos, rightPos, toolMode) {
    const now = performance.now();
    if (now - this.lastSendTime < 1000 / 15) return; // ~15Hz
    this.lastSendTime = now;
    
    this.send('pose', {
      headPos: headPos.toArray(),
      headQuat: headQuat.toArray(),
      leftPos: leftPos.toArray(),
      rightPos: rightPos.toArray(),
      toolMode
    });
  }

  sendHealth(current, max) {
    this.send('health', { current, max });
  }

  sendWindState(angleDeg, speed01) {
    if (this.isHost) {
      this.send('wind', { angleDeg, speed01 });
    }
  }

  sendArrowFired(origin, dir, speed, arrowType, strength) {
    this.send('arrowFired', {
      origin: origin.toArray(),
      dir: dir.toArray(),
      speed,
      arrowType,
      strength
    });
  }

  sendAttackForce(order) {
    this.send('attackForce', { order });
  }

  sendGameOver(winner) {
    this.send('gameOver', { winner });
  }
}
