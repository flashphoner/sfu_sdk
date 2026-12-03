import {SfuExtended} from "../../../src";
import {connect, waitForEvent, waitForUsers} from "../../util/utils";
import {ALL_TAG, TEST_USER_0, TEST_USER_0_TAG, TEST_USER_1, TEST_USER_2} from "../../util/constants";
import {ClientFeature, MessageTargetEntityType, SfuEvent, UnseenMarkAdded, UnseenMarksRemoved} from "../../../src/sdk/constants";

describe("unseen mentions", () => {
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

    const createChat = async (members: Array<string>) => {
        const chat = await bob.createChat({members});
        return {chat, target: {targetEntityType: MessageTargetEntityType.CHAT, targetEntityId: {chatId: chat.id}}};
    };
    const createGroup = () => createChat([TEST_USER_0.username, TEST_USER_1.username, TEST_USER_2.username]);

    const queueOf = async (user: SfuExtended, target: object) => (await user.getUnseenMentions(target as never)).marks
        .map((mark) => mark.messageId);


    it("should queue a tag of the user, a tag of all and a reply, in the order they came", async () => {
        const {chat, target} = await createGroup();
        const own = await bob.sendMessage({...target, body: "bob's question"});
        const added = waitForEvent<UnseenMarkAdded>(bob, SfuEvent.UNSEEN_MENTION_ADDED);
        const tagged = await alice.sendMessage({...target, body: `hi ${TEST_USER_0_TAG}`});
        expect((await added).messageId).toEqual(tagged.id);
        await alice.sendMessage({...target, body: "nothing for bob"});
        const all = await kiri.sendMessage({...target, body: `hi ${ALL_TAG}`});
        const reply = await kiri.sendMessage({...target, body: "an answer", parentId: own.id});

        expect(await queueOf(bob, target)).toEqual([tagged.id, all.id, reply.id]);
        expect(await queueOf(kiri, target)).toEqual([]);
        await bob.deleteChat(chat);
    });

    it("should mention only the addressee of a private message", async () => {
        const {chat, target} = await createGroup();
        const secret = await alice.sendMessage({...target, body: `hi ${ALL_TAG}`, to: TEST_USER_0.username});

        expect(await queueOf(bob, target)).toEqual([secret.id]);
        expect(await queueOf(kiri, target)).toEqual([]);
        await bob.deleteChat(chat);
    });

    it("should keep no mentions in a chat of two", async () => {
        const {chat, target} = await createChat([TEST_USER_0.username, TEST_USER_1.username]);
        await alice.sendMessage({...target, body: `hi ${TEST_USER_0_TAG}`});

        expect(await queueOf(bob, target)).toEqual([]);
        await bob.deleteChat(chat);
    });

    it("should drop a deleted message", async () => {
        const {chat, target} = await createGroup();
        const tagged = await alice.sendMessage({...target, body: `hi ${TEST_USER_0_TAG}`});
        const removed = waitForEvent<UnseenMarksRemoved>(bob, SfuEvent.UNSEEN_MENTIONS_REMOVED);
        await alice.deleteMessage({...target, messageId: tagged.id});

        expect((await removed).messageIds).toEqual([tagged.id]);
        expect(await queueOf(bob, target)).toEqual([]);
        await bob.deleteChat(chat);
    });

    it("should take seen mentions out and tell the other sessions of the user", async () => {
        const {chat, target} = await createGroup();
        const first = await alice.sendMessage({...target, body: `one ${TEST_USER_0_TAG}`});
        const second = await alice.sendMessage({...target, body: `two ${TEST_USER_0_TAG}`});
        const bobElsewhere = await connect(TEST_USER_0);
        try {
            const removed = waitForEvent<UnseenMarksRemoved>(bobElsewhere, SfuEvent.UNSEEN_MENTIONS_REMOVED);
            await bob.markMentionsSeen({...target, messageIds: [first.id]});

            expect((await removed).messageIds).toEqual([first.id]);
            expect(await queueOf(bob, target)).toEqual([second.id]);
        } finally {
            await bobElsewhere.disconnect();
        }
        await bob.deleteChat(chat);
    });

    it("should reject a request the server fails", async () => {
        const {chat, target} = await createGroup();
        const tagged = await alice.sendMessage({...target, body: `hi ${TEST_USER_0_TAG}`});

        await expect(bob.getUnseenMentions({targetEntityType: MessageTargetEntityType.CHAT} as never)).rejects.toBeTruthy();
        await expect(bob.markMentionsSeen({...target} as never)).rejects.toBeTruthy();
        expect(await queueOf(bob, target)).toEqual([tagged.id]);
        await bob.deleteChat(chat);
    });

    it("should take the mentions a client without the unseen marks has read out of the queue", async () => {
        const {chat, target} = await createGroup();
        const tagged = await alice.sendMessage({...target, body: `hi ${TEST_USER_0_TAG}`});
        const later = await alice.sendMessage({...target, body: `later ${TEST_USER_0_TAG}`});
        expect(await queueOf(bob, target)).toEqual([tagged.id, later.id]);

        const removed = waitForEvent<UnseenMarksRemoved>(bob, SfuEvent.UNSEEN_MENTIONS_REMOVED);
        await bob.markMessageRead({...target, id: tagged.id});

        expect((await removed).messageIds).toEqual([tagged.id]);
        expect(await queueOf(bob, target)).toEqual([later.id]);
        await bob.deleteChat(chat);
    });

    it("should leave the mentions to a client that takes them out itself", async () => {
        const {chat, target} = await createGroup();
        const tagged = await alice.sendMessage({...target, body: `hi ${TEST_USER_0_TAG}`});
        const bobWithMarks = await connect(TEST_USER_0, [ClientFeature.UNSEEN_MARKS]);
        try {
            await bobWithMarks.markMessageRead({...target, id: tagged.id});

            expect(await queueOf(bob, target)).toEqual([tagged.id]);
        } finally {
            await bobWithMarks.disconnect();
        }
        await bob.deleteChat(chat);
    });
});
