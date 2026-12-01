import { Redirect, useLocalSearchParams } from 'expo-router';

// Invite links land here: exp://…/--/invite/<token> in Expo Go,
// myconnect://invite/<token> in builds, https://<domain>/invite/<token> later.
export default function InviteLinkRoute() {
  const { token } = useLocalSearchParams<{ token: string }>();
  return <Redirect href={{ pathname: '/accept-invite', params: { t: token } }} />;
}
