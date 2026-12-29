package dev.lucas.mestrelauncher;

import android.service.notification.NotificationListenerService;

/**
 * Android only tells the name of the song to apps with notification access, and that access needs a
 * service to be granted to. Notifications themselves are never read.
 */
public class MediaAccess extends NotificationListenerService {
}
