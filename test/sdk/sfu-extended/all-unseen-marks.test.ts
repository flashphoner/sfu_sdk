import {SfuExtended} from "../../../src";
import {connect, waitForUsers} from "../../util/utils";
import {ALL_TAG, TEST_USER_0, TEST_USER_0_TAG, TEST_USER_1, TEST_USER_2} from "../../util/constants";
import {MessageTargetEntityType} from "../../../src/sdk/constants";

describe("all unseen marks", () => {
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

    it("should tell the reactions and the mentions of every entity of the user", async () => {
        const group = await bob.createChat({members: [TEST_USER_0.username, TEST_USER_1.username, TEST_USER_2.username]});
        const other = await bob.createChat({members: [TEST_USER_0.username, TEST_USER_1.username, TEST_USER_2.username]});
        const inGroup = {targetEntityType: MessageTargetEntityType.CHAT, targetEntityId: {chatId: group.id}};
        const inOther = {targetEntityType: MessageTargetEntityType.CHAT, targetEntityId: {chatId: other.id}};
        const own = await bob.sendMessage({...inGroup, body: "bob's"});
        await alice.addReactionOnMessage({...inGroup, messageId: own.id, reaction: "👍"});
        const mention = await kiri.sendMessage({...inOther, body: `hi ${TEST_USER_0_TAG}`});

        const {entities} = await bob.getAllUnseenMarks();
        const byChat = new Map(entities.map((entity) => [entity.targetEntityId.chatId, entity]));

        expect(byChat.get(group.id)?.targetEntityType).toEqual(MessageTargetEntityType.CHAT);
        expect(byChat.get(group.id)?.reactions.map((mark) => mark.messageId)).toEqual([own.id]);
        expect(byChat.get(group.id)?.mentions).toEqual([]);
        expect(byChat.get(other.id)?.mentions.map((mark) => mark.messageId)).toEqual([mention.id]);
        await bob.deleteChat(group);
        await bob.deleteChat(other);
    });

    const chatIdsWithMarks = async (user: SfuExtended) => (await user.getAllUnseenMarks()).entities
        .map((entity) => entity.targetEntityId.chatId);

    it("should forget the marks of a deleted chat", async () => {
        const group = await bob.createChat({members: [TEST_USER_0.username, TEST_USER_1.username, TEST_USER_2.username]});
        const target = {targetEntityType: MessageTargetEntityType.CHAT, targetEntityId: {chatId: group.id}};
        const own = await bob.sendMessage({...target, body: "bob's"});
        await alice.addReactionOnMessage({...target, messageId: own.id, reaction: "👍"});
        expect(await chatIdsWithMarks(bob)).toContain(group.id);

        await bob.deleteChat(group);

        expect(await chatIdsWithMarks(bob)).not.toContain(group.id);
    });

    it("should forget the marks of a removed member, also once the member is back", async () => {
        const group = await bob.createChat({members: [TEST_USER_0.username, TEST_USER_1.username, TEST_USER_2.username]});
        const target = {targetEntityType: MessageTargetEntityType.CHAT, targetEntityId: {chatId: group.id}};
        await kiri.sendMessage({...target, body: `hi ${ALL_TAG}`});
        expect(await chatIdsWithMarks(alice)).toContain(group.id);

        await bob.removeMemberFromChat({id: group.id, member: TEST_USER_1.username});
        expect(await chatIdsWithMarks(alice)).not.toContain(group.id);
        expect(await chatIdsWithMarks(bob)).toContain(group.id);

        await bob.addMemberToChat({id: group.id, member: TEST_USER_1.username});
        expect(await chatIdsWithMarks(alice)).not.toContain(group.id);
        await bob.deleteChat(group);
    });
});
