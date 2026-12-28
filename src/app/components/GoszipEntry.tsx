'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import HomePage from '@/app/components/HomePage';

const loadAuthDrawer = () => import('@/app/components/AuthDrawerModal');
const AuthDrawerModal = dynamic(loadAuthDrawer, { ssr: false });

export default function GoszipEntry({ initialHasChatParams = false }: { initialHasChatParams?: boolean }) {
  const router = useRouter();
  const [authDrawerOpen, setAuthDrawerOpen] = useState(false);

  useEffect(() => {
    if (!initialHasChatParams) return;
    router.replace(`/chat${window.location.search}`);
  }, [initialHasChatParams, router]);

  const preloadChatRoute = useCallback(() => {
    router.prefetch('/chat');
    void loadAuthDrawer();
  }, [router]);

  const enter = useCallback(() => {
    const savedToken = typeof window !== 'undefined' ? localStorage.getItem('chatroom-token') : null;
    if (savedToken) {
      router.push('/chat');
      return;
    }
    setAuthDrawerOpen(true);
  }, [router]);

  return (
    <>
      <HomePage onEnter={enter} onPreload={preloadChatRoute} />
      {authDrawerOpen && (
        <AuthDrawerModal
          onAuthenticated={token => {
            localStorage.setItem('chatroom-token', token);
            setAuthDrawerOpen(false);
            router.push('/chat');
          }}
          onClose={() => setAuthDrawerOpen(false)}
        />
      )}
    </>
  );
}
