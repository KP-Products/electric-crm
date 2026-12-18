'use client';
import { ArrowLeftOutlined, ArrowRightOutlined } from '@ant-design/icons';
import { K_SIZE_80, K_SIZE_254 } from '@constant';
import { Button, Layout } from 'antd';
import Header from 'layout/AppLayout/components/Header';
import NavigationMenu from 'layout/AppLayout/components/NavigationMenu';
import { CSSProperties, ReactNode, useState } from 'react';
import { useResponsive } from 'utils/responsive';
import Footer from './components/Footer';

const { Sider } = Layout;

const AppLayout = ({ children }: { children: ReactNode }) => {
  const { isDesktop } = useResponsive();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const sidebarWidth = sidebarCollapsed ? K_SIZE_80 : K_SIZE_254;

  return (
    <Layout
      className="min-h-screen"
      style={{ '--sidebar-width': `${isDesktop ? sidebarWidth : 0}px` } as CSSProperties}
    >
      {isDesktop && (
        <>
          <Button
            type="text"
            shape="circle"
            className="!fixed left-[var(--sidebar-width)] top-32 z-20 -translate-x-1/2 !bg-color-200"
            icon={sidebarCollapsed ? <ArrowRightOutlined /> : <ArrowLeftOutlined />}
            aria-label={sidebarCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            aria-controls="desktop-sidebar"
            aria-expanded={!sidebarCollapsed}
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          />
          <Sider
            id="desktop-sidebar"
            className="!fixed inset-y-0 left-0 z-[2] overflow-auto !transition-none"
            width={sidebarWidth}
            theme="light"
          >
            <NavigationMenu collapsed={sidebarCollapsed} showUserMenu />
          </Sider>
        </>
      )}
      <Layout className="ml-[var(--sidebar-width)]">
        {!isDesktop && <Header />}
        {children}
        <Footer />
      </Layout>
    </Layout>
  );
};

export default AppLayout;
