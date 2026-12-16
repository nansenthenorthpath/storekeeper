import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { session } from '../session';

export function useLiveRoom(room: string | null, onChange: () => void): void {
  const handler = useRef(onChange);
  handler.current = onChange;
  useEffect(() => {
    const token = session.token();
    if (!room || !token) return;
    const socket = io({ auth: { token } });
    socket.on('connect', () => {
      socket.emit('join', room);
      handler.current();
    });
    socket.on('changed', () => handler.current());
    return () => {
      socket.disconnect();
    };
  }, [room]);
}
