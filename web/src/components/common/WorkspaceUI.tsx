import { MenuFoldOutlined, MenuUnfoldOutlined, RightOutlined } from '@ant-design/icons';
import { Button, Flex, Typography } from 'antd';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AetherLogo } from './AetherLogo';

interface BrandRowProps {
  collapsed?: boolean;
  onToggle?: () => void;
  title: ReactNode;
}

export function WorkspaceBrandRow({ collapsed, onToggle, title }: BrandRowProps) {
  const { t } = useTranslation();
  return (
    <Flex
      align="center"
      justify={collapsed ? 'center' : 'space-between'}
      style={{ height: 34, paddingInline: collapsed ? 0 : 6, marginBottom: onToggle ? 10 : 0 }}
    >
      {!collapsed && (
        <Flex align="center" gap={8} style={{ minWidth: 0 }}>
          <AetherLogo size={20} />
          <Typography.Text strong ellipsis style={{ fontSize: 14, letterSpacing: '-0.01em' }}>
            {title}
          </Typography.Text>
        </Flex>
      )}
      {onToggle && (
        <Button
          type="text"
          shape="circle"
          aria-label={t('common.toggleSidebar')}
          aria-expanded={!collapsed}
          icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
          onClick={onToggle}
        />
      )}
    </Flex>
  );
}

interface PromptCardProps {
  icon: ReactNode;
  toneClass: string;
  label: string;
  description: string;
  disabled?: boolean;
  onClick: () => void;
}

export function WorkspacePromptCard({ icon, toneClass, label, description, disabled, onClick }: PromptCardProps) {
  return (
    <button type="button" className="dsh-hero-card" disabled={disabled} onClick={onClick}>
      <span className={`dsh-hero-card-icon ${toneClass}`} aria-hidden="true">{icon}</span>
      <span className="dsh-hero-card-body">
        <span className="dsh-hero-card-title">
          <span>{label}</span>
          <RightOutlined className="dsh-hero-card-arrow" aria-hidden="true" />
        </span>
        <span className="dsh-hero-card-desc">{description}</span>
      </span>
    </button>
  );
}
