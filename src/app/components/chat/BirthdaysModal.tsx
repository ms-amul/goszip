'use client';

import { Cake } from 'lucide-react';
import GlassDrawer from './GlassDrawer';
import MemberBadges from '@/app/components/MemberBadges';
import UserAvatar from '@/app/components/UserAvatar';
import type { Contact } from './types';

interface BirthdaysModalProps {
  upcomingBirthdays: Array<{ contact: Contact; next: Date; days: number }>;
  onSelectContact: (contact: Contact) => void;
  onClose: () => void;
}

export default function BirthdaysModal({ upcomingBirthdays, onSelectContact, onClose }: BirthdaysModalProps) {
  return (
    <GlassDrawer
      title="Member birthdays"
      eyebrow="Community"
      ariaLabel="Member birthdays"
      leading={<Cake className="h-4 w-4 text-[var(--accent-text)]" />}
      onClose={onClose}
    >
      <div className="divide-y divide-[var(--glass-border)]">
          {upcomingBirthdays.length ? (
            upcomingBirthdays.map(({ contact, next, days }) => (
              <button
                key={contact.id}
                onClick={() => {
                  onClose();
                  onSelectContact(contact);
                }}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-[var(--accent-soft)]"
              >
                <UserAvatar username={contact.username} src={contact.profileImage} gender={contact.gender} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1">
                    <MemberBadges badges={contact.badges} role={contact.role} />
                    <span className="truncate text-xs font-medium text-[var(--text-primary)]">{contact.username}</span>
                  </span>
                  <span className="mt-1 block text-[10px] text-[var(--text-secondary)]">
                    {days === 0 ? 'Birthday today · Send a message' : days === 1 ? 'Birthday tomorrow' : `Birthday in ${days} days`}
                  </span>
                </span>
                <time className="text-[11px] font-medium text-[var(--accent-text)]">
                  {next.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                </time>
              </button>
            ))
          ) : (
            <p className="p-6 text-center text-xs text-[var(--text-secondary)]">No members have shared a birthday yet.</p>
          )}
      </div>
    </GlassDrawer>
  );
}
