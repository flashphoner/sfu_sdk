import {SfuExtended} from "../../../src";
import {connect, waitForEvent, waitForUsers} from "../../util/utils";
import {TEST_USER_0, TEST_USER_0_TAG, TEST_USER_1, TEST_USER_2} from "../../util/constants";
import {LastReadMessageUpdated, MessageTargetEntityType, SfuEvent} from "../../../src/sdk/constants";

describe("unread count", () => {
    let bob: SfuExtended;
    let alice: SfuExtended;
    let kiri: SfuExtended;
    beforeEach(async () => {
        const users = await waitForUsers();
        bob = users.bob;
        alice = users.alice;
        kiri = await connect(TEST_USER_2);
    });
    afterEach(async () => {
        await bob.disconnect();
        await alice.disconnect();
        await kiri.disconnect();
    });

    const createGroup = async () => {
        const chat = await bob.createChat({members: [TEST_USER_0.username, TEST_USER_1.username, TEST_USER_2.username]});
        const target = {targetEntityType: MessageTargetEntityType.CHAT, targetEntityId: {chatId: chat.id}};
        await bob.sendMessage({...target, body: "read up to here"});
        return {chat, target};
    };

    it("should count every unread message of others next to the mentions", async () => {
        const {chat, target} = await createGroup();
        await alice.sendMessage({...target, body: "first"});
        await kiri.sendMessage({...target, body: "second"});
        await alice.sendMessage({...target, body: `third ${TEST_USER_0_TAG}`});

        const counts = await bob.getUnreadMessagesCount(target);

        expect(counts.unreadMessagesCount).toEqual(1);
        expect(counts.unreadCount).toEqual(3);
        await bob.deleteChat(chat);
    });

    it("should tell what stays unread after a read", async () => {
        const {chat, target} = await createGroup();
        const first = await alice.sendMessage({...target, body: "first"});
        await kiri.sendMessage({...target, body: "second"});
        await alice.sendMessage({...target, body: "third"});

        expect((await bob.getUnreadMessagesCount(target)).unreadCount).toEqual(3);
        const read = await bob.markMessageRead({...target, id: first.id});

        expect(read.updateInfo.unreadCount).toEqual(2);
        await bob.deleteChat(chat);
    });

    it("should not count a deleted message", async () => {
        const {chat, target} = await createGroup();
        await alice.sendMessage({...target, body: "kept"});
        const deleted = await alice.sendMessage({...target, body: "deleted"});
        await alice.deleteMessage({...target, messageId: deleted.id});

        expect((await bob.getUnreadMessagesCount(target)).unreadCount).toEqual(1);
        await bob.deleteChat(chat);
    });

    it("should tell what is unread again after marking a message unread", async () => {
        const {chat, target} = await createGroup();
        await alice.sendMessage({...target, body: "first"});
        const second = await kiri.sendMessage({...target, body: "second"});
        const third = await alice.sendMessage({...target, body: "third"});
        await bob.markMessageRead({...target, id: third.id});

        const unread = await bob.markMessageUnread({...target, id: second.id});

        expect(unread.updateInfo.unreadCount).toEqual(2);
        await bob.deleteChat(chat);
    });

    it("should tell the other sessions of the user what stays unread after a read", async () => {
        const {chat, target} = await createGroup();
        const first = await alice.sendMessage({...target, body: "first"});
        await kiri.sendMessage({...target, body: "second"});
        const bobElsewhere = await connect(TEST_USER_0);
        try {
            const updated = waitForEvent<LastReadMessageUpdated>(bobElsewhere, SfuEvent.LAST_READ_MESSAGE_UPDATED);
            await bob.markMessageRead({...target, id: first.id});

            expect((await updated).updateInfo.unreadCount).toEqual(1);
        } finally {
            await bobElsewhere.disconnect();
        }
        await bob.deleteChat(chat);
    });
});
