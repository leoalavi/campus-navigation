import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'package:campus_navigation/core/config/review_config.dart';

/// Wraps the app with the private University review banner when the build
/// sets `REVIEW_ENVIRONMENT=true`; returns [child] unchanged otherwise.
///
/// Same wording and links as the Syllabus Sync and Sylla review banners.
/// English-only on purpose: its audience is the University's reviewers.
class ReviewBannerFrame extends StatelessWidget {
  const ReviewBannerFrame({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (!ReviewConfig.isReviewEnvironment) return child;
    return Column(
      children: [
        const _ReviewBanner(),
        Expanded(
          // The banner already consumed the top safe area.
          child: MediaQuery.removePadding(
            context: context,
            removeTop: true,
            child: child,
          ),
        ),
      ],
    );
  }
}

class _ReviewBanner extends StatefulWidget {
  const _ReviewBanner();

  @override
  State<_ReviewBanner> createState() => _ReviewBannerState();
}

class _ReviewBannerState extends State<_ReviewBanner> {
  // Shown inline: the banner sits above the app's Navigator, so a dialog
  // can't be opened from here.
  bool _showDisclaimer = false;

  Future<void> _open(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    await launchUrl(uri, webOnlyWindowName: '_self');
  }

  @override
  Widget build(BuildContext context) {
    // Same layout as the Syllabus Sync and Sylla review banners: badge,
    // one-line statement, product pills, primary "Reviewer guide" button.
    // Colours follow the app theme, so it suits light and dark mode.
    final scheme = Theme.of(context).colorScheme;
    final textStyle = TextStyle(
      fontSize: 12,
      height: 1.35,
      color: scheme.onSurfaceVariant,
    );
    final products = <(String, String, bool)>[
      if (ReviewConfig.syllabusSyncUrl.isNotEmpty)
        ('Syllabus Sync', ReviewConfig.syllabusSyncUrl, false),
      if (ReviewConfig.syllaUrl.isNotEmpty)
        ('Sylla', ReviewConfig.syllaUrl, false),
      ('Campus Navigation', '', true),
    ];

    Widget pill(String label, {required bool current, VoidCallback? onTap}) {
      return Material(
        color: Colors.transparent,
        shape: StadiumBorder(
          side: BorderSide(
            color: current
                ? scheme.primary.withValues(alpha: 0.5)
                : scheme.outlineVariant,
          ),
        ),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            child: Text(
              label,
              style: textStyle.copyWith(
                fontWeight: FontWeight.w600,
                color: current ? scheme.primary : scheme.onSurface,
              ),
            ),
          ),
        ),
      );
    }

    return Semantics(
      container: true,
      label: 'University review environment',
      child: Material(
        color: scheme.surfaceContainer,
        child: SafeArea(
          bottom: false,
          child: Container(
            width: double.infinity,
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: scheme.outlineVariant)),
            ),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Wrap(
              spacing: 8,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 5,
                  ),
                  decoration: ShapeDecoration(
                    color: scheme.primary.withValues(alpha: 0.12),
                    shape: const StadiumBorder(),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.verified_user_outlined,
                        size: 14,
                        color: scheme.primary,
                      ),
                      const SizedBox(width: 6),
                      Text(
                        'University review',
                        style: textStyle.copyWith(
                          fontWeight: FontWeight.w700,
                          color: scheme.primary,
                        ),
                      ),
                    ],
                  ),
                ),
                Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: 'Synthetic data only. ',
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: scheme.onSurface,
                        ),
                      ),
                      const TextSpan(text: ReviewConfig.independenceStatement),
                    ],
                  ),
                  style: textStyle,
                ),
                pill(
                  _showDisclaimer ? 'Hide disclaimer' : 'Disclaimer',
                  current: false,
                  onTap: () =>
                      setState(() => _showDisclaimer = !_showDisclaimer),
                ),
                for (final (label, url, current) in products)
                  pill(
                    label,
                    current: current,
                    onTap: current ? null : () => _open(url),
                  ),
                if (ReviewConfig.syllabusSyncUrl.isNotEmpty)
                  Material(
                    color: scheme.primary,
                    shape: const StadiumBorder(),
                    child: InkWell(
                      customBorder: const StadiumBorder(),
                      onTap: () =>
                          _open('${ReviewConfig.syllabusSyncUrl}/review'),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 5,
                        ),
                        child: Text(
                          'Reviewer guide →',
                          style: textStyle.copyWith(
                            fontWeight: FontWeight.w700,
                            color: scheme.onPrimary,
                          ),
                        ),
                      ),
                    ),
                  ),
                if (_showDisclaimer)
                  SizedBox(
                    width: double.infinity,
                    child: Text(ReviewConfig.disclaimer, style: textStyle),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
