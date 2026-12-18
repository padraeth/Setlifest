package cv.setlifest.app;

/**
 * Real in-app habit icons for the good-habits widget: the same
 * Lucide line icons the app shows in عادت‌های خوب (HABIT_ICONS
 * in App.tsx), as SVG path data on a 24x24 grid, stroked in
 * each habit's own colour. Generated from lucide-react icon
 * nodes; circles/rects/lines converted to equivalent paths.
 */
final class HabitIcons {

    private HabitIcons() {}

    static String[] paths(String key) {
        if (key == null) return STAR;
        switch (key) {
            case "Flame":
                return FLAME;
            case "Dumbbell":
                return DUMBBELL;
            case "BookOpen":
                return BOOKOPEN;
            case "Droplets":
                return DROPLETS;
            case "Brain":
                return BRAIN;
            case "Heart":
                return HEART;
            case "Sun":
                return SUN;
            case "Moon":
                return MOON;
            case "Coffee":
                return COFFEE;
            case "Apple":
                return APPLE;
            case "Bike":
                return BIKE;
            case "Footprints":
                return FOOTPRINTS;
            case "Music":
                return MUSIC;
            case "PenTool":
                return PENTOOL;
            case "Code":
                return CODE;
            case "Laptop":
                return LAPTOP;
            case "Smartphone":
                return SMARTPHONE;
            case "Bed":
                return BED;
            case "AlarmClock":
                return ALARMCLOCK;
            case "Timer":
                return TIMER;
            case "Zap":
                return ZAP;
            case "Trophy":
                return TROPHY;
            case "Target":
                return TARGET;
            case "Shield":
                return SHIELD;
            case "Wallet":
                return WALLET;
            case "Briefcase":
                return BRIEFCASE;
            case "Smile":
                return SMILE;
            case "Leaf":
                return LEAF;
            case "Compass":
                return COMPASS;
            default:
                return STAR;
        }
    }

    private static final String[] FLAME = {
        "M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4",
    };

    private static final String[] DUMBBELL = {
        "M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z",
        "m2.5 21.5 1.4-1.4",
        "m20.1 3.9 1.4-1.4",
        "M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z",
        "m9.6 14.4 4.8-4.8",
    };

    private static final String[] BOOKOPEN = {
        "M12 5v16",
        "M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z",
    };

    private static final String[] DROPLETS = {
        "M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05",
        "M12.56 6.6A11 11 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97",
    };

    private static final String[] BRAIN = {
        "M12 18V5",
        "M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4",
        "M17.707 6.294A3 3 0 1 0 12 5a3 3 0 1 0-5.707 1.294",
        "M17.996 5.125a4 4 0 0 1 2.526 5.77",
        "M18 18a4 4 0 0 0 2-7.465",
        "M19.967 17.482a4 4 0 1 1-7.967.517 4 4 0 1 1-7.967-.517",
        "M6 18a4 4 0 0 1-2-7.465",
        "M6.004 5.125a4 4 0 0 0-2.526 5.77",
    };

    private static final String[] HEART = {
        "M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5",
    };

    private static final String[] SUN = {
        "M 8 12 a 4 4 0 1 0 8 0 a 4 4 0 1 0 -8 0",
        "M12 2v2",
        "M12 20v2",
        "m4.93 4.93 1.41 1.41",
        "m17.66 17.66 1.41 1.41",
        "M2 12h2",
        "M20 12h2",
        "m6.34 17.66-1.41 1.41",
        "m19.07 4.93-1.41 1.41",
    };

    private static final String[] MOON = {
        "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401",
    };

    private static final String[] COFFEE = {
        "M10 2v2",
        "M14 2v2",
        "M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1",
        "M6 2v2",
    };

    private static final String[] APPLE = {
        "M12 6.528V3a1 1 0 0 1 1-1",
        "M18.237 21A15 15 0 0 0 22 11a6 6 0 0 0-10-4.472A6 6 0 0 0 2 11a15.1 15.1 0 0 0 3.763 10 3 3 0 0 0 3.648.648 5.5 5.5 0 0 1 5.178 0A3 3 0 0 0 18.237 21",
    };

    private static final String[] BIKE = {
        "M12 17.5v-2.672a2 2 0 0 0-.586-1.414l-2.006-2.006a.5.5 0 0 1 .053-.754l3.116-2.337a.5.5 0 0 1 .716.123l1.113 1.67a2 2 0 0 0 1.664.89H17",
        "M 15 5 a 1 1 0 1 0 2 0 a 1 1 0 1 0 -2 0",
        "M 15 17.5 a 3.5 3.5 0 1 0 7 0 a 3.5 3.5 0 1 0 -7 0",
        "M 2 17.5 a 3.5 3.5 0 1 0 7 0 a 3.5 3.5 0 1 0 -7 0",
    };

    private static final String[] FOOTPRINTS = {
        "M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0",
        "M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0",
        "M16 17h4",
        "M4 13h4",
    };

    private static final String[] MUSIC = {
        "M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19",
        "M 15 16 a 3 3 0 1 0 6 0 a 3 3 0 1 0 -6 0",
        "M 3 19 a 3 3 0 1 0 6 0 a 3 3 0 1 0 -6 0",
    };

    private static final String[] PENTOOL = {
        "m18 13-.654-4.736a4 4 0 0 0-2.756-3.266l-9.163-2.9a2 2 0 0 0-2.017.493l-.82.819a2 2 0 0 0-.492 2.017l2.9 9.163a4 4 0 0 0 3.266 2.756L13 18",
        "M18.648 12.352a1.205 1.205 0 0 1 1.704 0l1.296 1.296a1.205 1.205 0 0 1 0 1.704l-6.296 6.296a1.205 1.205 0 0 1-1.704 0l-1.296-1.296a1.205 1.205 0 0 1 0-1.704z",
        "m3 3 6.586 6.586",
        "M 9 11 a 2 2 0 1 0 4 0 a 2 2 0 1 0 -4 0",
    };

    private static final String[] CODE = {
        "m16 18 6-6-6-6",
        "m8 6-6 6 6 6",
    };

    private static final String[] LAPTOP = {
        "M18 5a2 2 0 0 1 2 2v8.526a2 2 0 0 0 .212.897l1.068 2.127a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45l1.068-2.127A2 2 0 0 0 4 15.526V7a2 2 0 0 1 2-2z",
        "M20.054 15.987H3.946",
    };

    private static final String[] SMARTPHONE = {
        "M 8 2 h 8 a 2 2 0 0 1 2 2 v 16 a 2 2 0 0 1 -2 2 h -8 a 2 2 0 0 1 -2 -2 v -16 a 2 2 0 0 1 2 -2 z",
        "M12 18h.01",
    };

    private static final String[] BED = {
        "M2 4v16",
        "M2 8h18a2 2 0 0 1 2 2v10",
        "M2 17h20",
        "M6 8v9",
    };

    private static final String[] ALARMCLOCK = {
        "M 4 13 a 8 8 0 1 0 16 0 a 8 8 0 1 0 -16 0",
        "M12 9v4l2 2",
        "M5 3 2 6",
        "m22 6-3-3",
        "M6.38 18.7 4 21",
        "M17.64 18.67 20 21",
    };

    private static final String[] TIMER = {
        "M 10 2 L 14 2",
        "M 12 14 L 15 11",
        "M 4 14 a 8 8 0 1 0 16 0 a 8 8 0 1 0 -16 0",
    };

    private static final String[] ZAP = {
        "M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z",
    };

    private static final String[] STAR = {
        "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z",
    };

    private static final String[] TROPHY = {
        "M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2",
        "M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2",
        "M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3",
        "M4 22h16",
        "M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z",
        "M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3",
    };

    private static final String[] TARGET = {
        "M 2 12 a 10 10 0 1 0 20 0 a 10 10 0 1 0 -20 0",
        "M 6 12 a 6 6 0 1 0 12 0 a 6 6 0 1 0 -12 0",
        "M 10 12 a 2 2 0 1 0 4 0 a 2 2 0 1 0 -4 0",
    };

    private static final String[] SHIELD = {
        "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
    };

    private static final String[] WALLET = {
        "M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1",
        "M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4",
    };

    private static final String[] BRIEFCASE = {
        "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16",
        "M 4 6 h 16 a 2 2 0 0 1 2 2 v 10 a 2 2 0 0 1 -2 2 h -16 a 2 2 0 0 1 -2 -2 v -10 a 2 2 0 0 1 2 -2 z",
    };

    private static final String[] SMILE = {
        "M15 10V9",
        "M16.472 15a6 6 0 0 1-8.943 0",
        "M9 10V9",
        "M 2 12 a 10 10 0 1 0 20 0 a 10 10 0 1 0 -20 0",
    };

    private static final String[] LEAF = {
        "M11 20a10 10 0 0 0 10-10 25.9 25.9 0 0 0-1.04-7.281 1 1 0 0 0-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0 0 11 20",
        "M2 21a5 5 0 0 1 2.911-4.544C7.613 15.212 8.351 15.24 11 13",
    };

    private static final String[] COMPASS = {
        "M 2 12 a 10 10 0 1 0 20 0 a 10 10 0 1 0 -20 0",
        "m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z",
    };

}
