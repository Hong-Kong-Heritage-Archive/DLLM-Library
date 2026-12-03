import React from "react";
import { useOutletContext } from "react-router-dom";
import { User } from "../generated/graphql";
import UserDetail from "../components/UserDetail";

interface OutletContext {
  email?: string | undefined | null;
  emailVerified?: boolean | undefined | null;
  user?: User;
  onSignOut?: () => Promise<void> | undefined;
}

const ProfilePage: React.FC = () => {
  const { user, onSignOut } = useOutletContext<OutletContext>();
  return user ? (
    <UserDetail userId={user.id} currentUser={user} signOut={onSignOut} />
  ) : null;
};

export default ProfilePage;
